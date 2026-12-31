<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali">
    <img src="../assets/banner.png" alt="NocoDB: যে সফটওয়্যারে আপনার ব্যবসা চলে, সেটি তৈরি করুন। ডেটাবেস, ইন্টারনাল অ্যাপ, অটোমেশন ও AI এজেন্ট।">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
ডেটাবেস, ইন্টারনাল অ্যাপ, অটোমেশন ও AI এজেন্টের জন্য নো-কোড প্ল্যাটফর্ম।<br>
আমাদের ক্লাউডে চালান, অথবা নিজের সার্ভারে।
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali"><b>ওয়েবসাইট</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali"><b>কমিউনিটি</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali"><b>ডকুমেন্টেশন</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>অন্যান্য ভাষা »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB-তে একটি সেলস CRM বেস, ডিলের গ্রিড ভিউ খোলা অবস্থায়">
</picture>

# NocoDB কী?

বেশিরভাগ ইন্টারনাল টুলের শুরু হয় এমন একটি স্প্রেডশিট থেকে, যা একসময় আর প্রয়োজন মেটাতে পারে না। NocoDB হলো সেই জায়গা, যেখানে টিমগুলো তার বিকল্প তৈরি করে, এক স্তর করে:

- **ডেটাবেস।** একটি টেবিল দিয়ে শুরু করুন, অন্য টেবিলের সঙ্গে লিংক করুন, আর একই রেকর্ডগুলো গ্রিড, kanban বোর্ড, ক্যালেন্ডার, গ্যালারি বা ফর্ম হিসেবে দেখুন। ভিউ বদলান, ডেটা নয়।
- **ইন্টারনাল অ্যাপ।** যাঁরা ব্যবহার করবেন তাঁদের জন্য টেবিলের ওপর পেজ ও ড্যাশবোর্ড সাজিয়ে দিন, সঙ্গে এমন চার্ট যা সরাসরি রেকর্ড থেকে লাইভ ডেটা দেখায়।
- **অটোমেশন।** প্রতিটি রেকর্ডের ক্ষেত্রে কী ঘটবে তা ঠিক করে দিন: webhook, ওয়ার্কফ্লো আর স্ক্রিপ্ট একঘেয়ে কাজগুলো সামলে নেবে।
- **AI।** কী দরকার তা সহজ ভাষায় বলুন, NocoAI টেবিল, ওয়ার্কফ্লো ও ড্যাশবোর্ড তৈরি করে দেবে, আর ডেটা মুছে বা নষ্ট করে ফেলতে পারে এমন কিছু করার আগে আপনার অনুমতি নেবে। আপনার নিজের এজেন্টগুলো বিল্ট-ইন MCP সার্ভারের মাধ্যমে একই ডেটা ব্যবহার করতে পারে।

আগে থেকেই PostgreSQL বা MySQL চালাচ্ছেন? ইমপোর্টের ঝামেলা নেই: ডেটাবেস কানেক্ট করুন আর আসল টেবিলের ওপরেই কাজ শুরু করুন। সোর্স অব ট্রুথ সেটিই থাকে।

GitHub-এ 65k স্টার। 40,000+ কোম্পানির আস্থা।

# আমাদের কমিউনিটিতে যোগ দিন

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# ইনস্টলেশন

কিছু ইনস্টল না করেই NocoDB ব্যবহার করে দেখতে [NocoDB Cloud-এ বিনামূল্যে শুরু করুন](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali)।

## এক কমান্ডে, আপনার নিজের সার্ভারে

Auto-upstall একটি Linux সার্ভারে প্রোডাকশনে ব্যবহারের উপযোগী করে NocoDB সেটআপ করে। Docker না থাকলে ইনস্টল করে নেয় এবং PostgreSQL ও Redis-সহ একটি Docker Compose স্ট্যাক তৈরি করে।

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

এতে কোনো প্রশ্ন ছাড়াই NocoDB পোর্ট 8080-এ চালু হয়ে যায়। নিজের ডোমেইনে HTTPS-এর জন্য, নিজে থেকেই রিনিউ হওয়া Let's Encrypt সার্টিফিকেটসহ:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

`--quick` বাদ দিলে ইনস্টলার ডোমেইন জানতে চাইবে, আর জানতে চাইবে সঙ্গে দেওয়া PostgreSQL ও Redis ব্যবহার করবেন, নাকি আপনার আগে থেকে চালু থাকা সার্ভিসগুলো। আপগ্রেড করতে পরে একই কমান্ড আবার চালান। স্ক্রিপ্ট ও তার সব ফ্ল্যাগ আছে [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall)-এ, আর ম্যানেজড ডেটাবেস, কাস্টম সার্টিফিকেট ও প্রাইভেট CA-র জন্য তৈরি Compose ফাইল আছে [docker-compose/examples](../../../docker-compose/examples)-এ।

## SQLite-সহ Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## PostgreSQL-সহ Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## অন্যান্য পদ্ধতি

ইনস্টলেশনের আরও পদ্ধতির জন্য [আমাদের ডকুমেন্টেশন](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=bengali) দেখুন।

> লোকাল মেশিনে চালালে nocodb ব্যবহার করতে এখানে যান: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# স্ক্রিনশট

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="ক্যালেন্ডার"></picture><br><b>ক্যালেন্ডার</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="গ্যালারি"></picture><br><b>গ্যালারি</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="ফর্ম"></picture><br><b>ফর্ম</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="ড্যাশবোর্ড"></picture><br><b>ড্যাশবোর্ড</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# ফিচার

### ডেটাবেস

- **ভিউ।** গ্রিড, গ্যালারি, ফর্ম, kanban, ক্যালেন্ডার, ম্যাপ, লিস্ট, টাইমলাইন ও Gantt, প্রতিটির নিজস্ব ফিল্টার, সর্ট, গ্রুপিং ও হিডেন ফিল্ড। কোনো ভিউ লক করুন, অথবা চাইলে পাসওয়ার্ড দিয়ে সবার জন্য শেয়ার করুন।
- **ফিল্ড টাইপ।** টেক্সট, লং ও রিচ টেক্সট, নাম্বার, কারেন্সি, পার্সেন্ট, ডিউরেশন, রেটিং, তারিখ, সিঙ্গেল ও মাল্টি সিলেক্ট, অ্যাটাচমেন্ট, ইউজার, চেকবক্স, ইমেইল, ফোন, URL, JSON, বারকোড ও QR কোড।
- **রিলেশন।** বিভিন্ন টেবিলের রেকর্ড লিংক করুন, তারপর লুকআপ দিয়ে ভ্যালু টেনে আনুন এবং রোলআপ ও ফর্মুলা দিয়ে সেগুলোর সারাংশ বের করুন।
- **কম্পিউটেড ফিল্ড।** ফাংশনের পুরো লাইব্রেরিসহ ফর্মুলা, URL খোলা বা webhook চালানোর বাটন, আর প্রতিটি রেকর্ডে তৈরির ও শেষবার বদলানোর সময়।
- **স্প্রেডশিটের মতো এডিটিং।** রেঞ্জ কপি-পেস্ট করুন, ড্র্যাগ করে ফিল করুন, একসঙ্গে অনেক রেকর্ড আপডেট করুন, আনডু ও রিডু করুন, আর প্রতিটি কলামের নিচে টোটাল দেখুন।
- **ফর্ম।** রেকর্ড সংগ্রহ করতে ফর্ম শেয়ার করুন, লিংক থেকে আগেই পূরণ করে দিন, অথবা একবারে একটি করে প্রশ্ন করতে সার্ভে মোডে যান।
- **রোল।** ওনার, ক্রিয়েটর, এডিটর, কমেন্টার ও ভিউয়ার, প্রতিটি বেসের জন্য আলাদাভাবে নির্ধারণ করা যায়।
- **কোলাবোরেশন।** রেকর্ডে কমেন্ট, কে কী বদলেছে তার হিস্ট্রি, আর নোটিফিকেশন।
- **শেয়ারিং।** পুরো বেস বা একটিমাত্র ভিউ পাবলিক লিংক দিয়ে শেয়ার করুন, আর যেকোনো ভিউ CSV বা Excel হিসেবে ডাউনলোড করুন।
- **ইমপোর্ট।** Airtable, CSV, Excel বা JSON থেকে ডেটা নিয়ে আসুন।
- **স্কিমা টুলস।** প্রতিটি টেবিলের রিলেশনশিপ ডায়াগ্রাম, আর এক ক্লিকে টেবিল ও বেস ডুপ্লিকেট করার সুবিধা।
- **প্রতিদিনের স্বাচ্ছন্দ্য।** ভিউয়ের ভেতরে সার্চ করুন, কমান্ড প্যালেট দিয়ে যেকোনো জায়গায় চলে যান, আর লাইট বা ডার্ক মোডে 40টি ভাষায় কাজ করুন।

### ইন্টারনাল অ্যাপ

- **ইন্টারফেস।** যে যে টিম ব্যবহার করে তাদের প্রত্যেকের জন্য টেবিলের ওপর পেজ তৈরি করুন, আর ঠিক করে দিন কে কী দেখবে।
- **ড্যাশবোর্ড।** নাম্বার টাইল এবং বার, লাইন, পাই ও ডোনাট চার্ট, যা সরাসরি আপনার রেকর্ড থেকে লাইভ ডেটা দেখায়।
- **ডকস।** যে টেবিল নিয়ে লেখা, তার পাশেই ডকুমেন্ট লিখুন।

### আপনার নিজের ডেটাবেস

- PostgreSQL, MySQL, SQL Server বা Oracle-কে ডেটা সোর্স হিসেবে কানেক্ট করুন এবং NocoDB-র ম্যানেজ করা টেবিলের পাশাপাশি আপনার লাইভ টেবিলেও কাজ করুন।

### অটোমেশন ও ইন্টিগ্রেশন

- **ওয়ার্কফ্লো ও স্ক্রিপ্ট।** কোড ছাড়াই ট্রিগার ও অ্যাকশন পরপর জুড়ে দিন, অথবা আরও নিয়ন্ত্রণ দরকার হলে স্ক্রিপ্ট লিখুন।
- রেকর্ড ইনসার্ট, আপডেট ও ডিলিটে **Webhook**।
- **চ্যাট:** Slack, Discord, Mattermost, Microsoft Teams, Twilio ও WhatsApp।
- **ইমেইল:** SMTP, AWS SES ও MailerSend।
- **স্টোরেজ:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 ও অন্যান্য S3-কম্প্যাটিবল সার্ভিস।

### API ও AI এজেন্ট

- **NocoAI।** কী দরকার তা সহজ ভাষায় বলুন, এটি টেবিল, ওয়ার্কফ্লো ও ড্যাশবোর্ড তৈরি করে দেবে, আর ডেটা মুছে বা নষ্ট করে ফেলতে পারে এমন কিছু করার আগে আপনার অনুমতি নেবে।
- **MCP সার্ভার**, যাতে Claude, Cursor ও অন্যান্য AI এজেন্ট আপনার বেস পড়তে ও তাতে লিখতে পারে।
- প্রতিটি টেবিলের জন্য **REST API**, সঙ্গে স্বয়ংক্রিয়ভাবে তৈরি Swagger ডকুমেন্টেশন ও API টোকেন।
- JavaScript ও TypeScript-এর জন্য **NocoDB SDK**।

### সিকিউরিটি ও অ্যাডমিনিস্ট্রেশন

- **পারমিশন।** রোলের ওপর টেবিল, ফিল্ড ও রো-লেভেল পারমিশন।
- **SSO ও অডিট লগ।** সিঙ্গেল সাইন-অন, আর কে কী করেছে তার লগ।

### মোবাইল অ্যাপ

NocoDB এখন [iOS](https://apps.apple.com/app/nocodb/id6845404260) ও [Android](https://play.google.com/store/apps/details?id=com.nocodb.app)-এ পাওয়া যাচ্ছে: প্রতিটি ভিউ আর প্রতিটি রেকর্ড আপনার পকেটে, NocoDB Cloud-এ কিংবা আপনার নিজের সার্ভারে।

<img src="../assets/mobile.png" alt="পাঁচটি ফোনে NocoDB: ক্যালেন্ডার, kanban বোর্ড, ড্যাশবোর্ড, রেকর্ড ও গ্যালারি। iOS ও Android-এ পাওয়া যাচ্ছে।" width="720">

# কন্ট্রিবিউট করুন

অনুগ্রহ করে [কন্ট্রিবিউশন গাইড](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md) দেখুন।

# আমরা এটি কেন তৈরি করছি?

বেশিরভাগ ইন্টারনেট ব্যবসা নিজেদের প্রয়োজন মেটাতে হয় স্প্রেডশিট, নয়তো ডেটাবেস ব্যবহার করে। একশো কোটিরও বেশি মানুষ প্রতিদিন একসঙ্গে মিলে স্প্রেডশিটে কাজ করেন। অথচ কম্পিউটিংয়ের দিক থেকে ডেটাবেস অনেক বেশি শক্তিশালী টুল হলেও, সেখানে একই গতিতে কাজ করা থেকে আমরা এখনও অনেক দূরে। SaaS পণ্য দিয়ে এর সমাধানের চেষ্টার ফল হয়েছে জঘন্য অ্যাক্সেস কন্ট্রোল, ভেন্ডর লক-ইন, ডেটা লক-ইন, হঠাৎ দাম পরিবর্তন এবং সবচেয়ে বড় কথা, ভবিষ্যতে কী করা সম্ভব তার ওপর একটি অদৃশ্য সীমা।

# আমাদের মিশন

আমাদের মিশন হলো ডেটাবেসের জন্য সবচেয়ে শক্তিশালী নো-কোড ইন্টারফেস তৈরি করা, যা বিশ্বের প্রতিটি ইন্টারনেট ব্যবসার নাগালে থাকবে। ন্যায্য ও টেকসই একটি মডেলের আওতায় এই সক্ষমতা সবার জন্য উন্মুক্ত করে আমরা শক্তিশালী কম্পিউটিং টুল সবার কাছে পৌঁছে দিতে চাই, যাতে একশো কোটিরও বেশি মানুষ ইন্টারনেটে নির্ভয়ে পরীক্ষা-নিরীক্ষা করার ও নতুন কিছু গড়ে তোলার দক্ষতা অর্জন করতে পারেন।

# লাইসেন্স

<p>
এই প্রজেক্টটি <a href="../../../LICENSE.md">Sustainable Use License</a>-এর অধীনে লাইসেন্সকৃত।
</p>

# কন্ট্রিবিউটর

আপনাদের অবদানের জন্য ধন্যবাদ! কমিউনিটির প্রতিটি অবদানকে আমরা কৃতজ্ঞতার সঙ্গে স্বীকার করি।

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
