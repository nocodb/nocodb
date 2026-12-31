<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean">
    <img src="../assets/banner.png" alt="NocoDB: 비즈니스를 움직이는 소프트웨어를 직접 만드세요. 데이터베이스, 사내 앱, 자동화, AI 에이전트.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
데이터베이스, 사내 앱, 자동화, AI 에이전트를 위한 노코드 플랫폼.<br>
클라우드에서도, 자체 서버에서도 사용할 수 있습니다.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean"><b>웹사이트</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean"><b>커뮤니티</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean"><b>문서</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>다른 언어 »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB의 영업 CRM 베이스. 거래 목록이 그리드 뷰로 열려 있는 화면">
</picture>

# NocoDB란?

사내 도구는 대부분 누군가 쓰다가 한계에 부딪힌 스프레드시트에서 시작됩니다. NocoDB는 팀이 그 대안을 한 겹씩 쌓아 올리는 곳입니다.

- **데이터베이스.** 테이블 하나로 시작해 다른 테이블과 연결하고, 같은 레코드를 그리드, 칸반 보드, 캘린더, 갤러리, 폼으로 살펴보세요. 바뀌는 것은 뷰일 뿐, 데이터는 그대로입니다.
- **사내 앱.** 테이블 위에 실제 사용자를 위한 페이지와 대시보드를 만들 수 있습니다. 차트는 레코드를 실시간으로 반영합니다.
- **자동화.** 레코드마다 어떤 일이 일어날지 정해 두세요. 웹훅, 워크플로, 스크립트가 번거로운 반복 작업을 대신 처리합니다.
- **AI.** 필요한 것을 평소 쓰는 말로 설명하면 NocoAI가 테이블, 워크플로, 대시보드를 만들어 주고, 되돌릴 수 없는 작업은 실행하기 전에 먼저 물어봅니다. 직접 운영하는 에이전트도 내장 MCP 서버를 통해 같은 데이터에 접근할 수 있습니다.

이미 PostgreSQL이나 MySQL을 운영하고 계신가요? 가져오기는 건너뛰세요. 데이터베이스를 연결하고 실제 테이블 위에서 바로 만들면 됩니다. 원본 데이터는 여전히 그 데이터베이스에 있습니다.

GitHub 스타 65k. 40,000+ 기업이 신뢰합니다.

# 커뮤니티에 참여하세요

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# 설치

아무것도 설치하지 않고 NocoDB를 써 보려면 [NocoDB Cloud에서 무료로 시작하세요](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean).

## 명령어 한 줄로, 내 서버에

Auto-upstall은 Linux 서버에 프로덕션용 NocoDB를 설치해 줍니다. Docker가 없으면 설치하고, PostgreSQL과 Redis가 포함된 Docker Compose 스택을 생성합니다.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

이렇게 하면 아무것도 묻지 않고 8080 포트에서 NocoDB가 실행됩니다. 자체 도메인에서 HTTPS를 사용하고 자동으로 갱신되는 Let's Encrypt 인증서를 적용하려면 다음과 같이 실행하세요.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

`--quick`을 빼면 설치 프로그램이 도메인과 함께, 번들로 제공되는 PostgreSQL과 Redis를 쓸지 이미 운영 중인 것을 쓸지 물어봅니다. 나중에 업그레이드할 때는 같은 명령어를 다시 실행하면 됩니다. 스크립트와 모든 플래그는 [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall)에 있고, 관리형 데이터베이스, 사용자 지정 인증서, 사설 CA를 위한 바로 쓸 수 있는 Compose 파일은 [docker-compose/examples](../../../docker-compose/examples)에 있습니다.

## Docker와 SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker와 PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## 기타 방법

더 많은 설치 방법은 [문서](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=korean)를 참고하세요

> 로컬에서 실행 중이라면 다음 주소로 NocoDB에 접속하세요: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# 스크린샷

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="칸반"></picture><br><b>칸반</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="캘린더"></picture><br><b>캘린더</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="갤러리"></picture><br><b>갤러리</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="폼"></picture><br><b>폼</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="대시보드"></picture><br><b>대시보드</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="간트"></picture><br><b>간트</b></td>
  </tr>
</table>

# 기능

### 데이터베이스

- **뷰.** 그리드, 갤러리, 폼, 칸반, 캘린더, 지도, 리스트, 타임라인, 간트를 제공하며, 뷰마다 필터, 정렬, 그룹화, 숨김 필드를 따로 설정할 수 있습니다. 뷰를 잠그거나, 필요하면 비밀번호를 걸어 공개적으로 공유할 수 있습니다.
- **필드 유형.** 텍스트, 긴 텍스트와 서식 있는 텍스트, 숫자, 통화, 퍼센트, 기간, 평점, 날짜, 단일 선택과 다중 선택, 첨부 파일, 사용자, 체크박스, 이메일, 전화번호, URL, JSON, 바코드, QR 코드.
- **관계.** 여러 테이블의 레코드를 연결한 다음, 룩업으로 값을 가져오고 롤업과 수식으로 집계하세요.
- **계산 필드.** 다양한 함수를 갖춘 수식, URL을 열거나 웹훅을 실행하는 버튼, 모든 레코드에 남는 생성 시각과 마지막 수정 시각.
- **스프레드시트식 편집.** 범위를 복사해 붙여 넣고, 드래그해서 채우고, 여러 레코드를 한 번에 수정하고, 실행 취소와 다시 실행을 쓰고, 모든 열 아래에서 합계를 확인하세요.
- **폼.** 폼을 공유해 레코드를 수집하고, 링크로 값을 미리 채우거나, 질문을 하나씩 보여 주는 설문 모드로 전환할 수 있습니다.
- **역할.** 소유자, 생성자, 편집자, 댓글 작성자, 뷰어를 베이스별로 지정합니다.
- **협업.** 레코드 댓글, 누가 무엇을 바꿨는지 보여 주는 변경 기록, 알림.
- **공유.** 베이스 전체나 뷰 하나를 공개 링크로 공유하고, 어떤 뷰든 CSV나 Excel로 내려받을 수 있습니다.
- **가져오기.** Airtable, CSV, Excel, JSON에서 데이터를 가져올 수 있습니다.
- **스키마 도구.** 모든 테이블의 관계 다이어그램, 그리고 클릭 한 번으로 끝나는 테이블과 베이스 복제.
- **편안한 사용성.** 뷰 안에서 검색하고, 명령 팔레트로 어디든 바로 이동하고, 라이트 모드나 다크 모드에서 40개 언어로 작업하세요.

### 사내 앱

- **인터페이스.** 테이블 위에 그 테이블을 쓰는 팀마다 페이지를 만들고, 누가 무엇을 볼지 정하세요.
- **대시보드.** 숫자 타일과 막대, 선, 파이, 도넛 차트가 레코드를 실시간으로 반영합니다.
- **문서.** 테이블 바로 옆에서 그 테이블을 설명하는 문서를 작성하세요.

### 기존 데이터베이스 연결

- PostgreSQL, MySQL, SQL Server, Oracle을 데이터 소스로 연결하면 NocoDB가 관리하는 테이블과 나란히 운영 중인 테이블을 그대로 다룰 수 있습니다.

### 자동화와 연동

- **워크플로와 스크립트.** 코드 없이 트리거와 액션을 이어 붙이거나, 더 세밀한 제어가 필요할 때는 스크립트를 작성하세요.
- **웹훅**: 레코드 추가, 수정, 삭제 시 실행됩니다.
- **채팅:** Slack, Discord, Mattermost, Microsoft Teams, Twilio, WhatsApp.
- **이메일:** SMTP, AWS SES, MailerSend.
- **스토리지:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 및 기타 S3 호환 서비스.

### API와 AI 에이전트

- **NocoAI.** 필요한 것을 평소 쓰는 말로 설명하면 테이블, 워크플로, 대시보드를 만들어 주고, 되돌릴 수 없는 작업은 실행하기 전에 먼저 물어봅니다.
- **MCP 서버**: Claude, Cursor 등 AI 에이전트가 베이스를 읽고 쓸 수 있습니다.
- **REST API**: 모든 테이블에 제공되며, 자동 생성되는 Swagger 문서와 API 토큰을 함께 지원합니다.
- **NocoDB SDK**: JavaScript와 TypeScript를 지원합니다.

### 보안과 관리

- **권한.** 역할에 더해 테이블·필드·행 수준 권한을 설정할 수 있습니다.
- **SSO와 감사 로그.** 싱글 사인온, 그리고 누가 무엇을 했는지 남는 로그.

### 모바일 앱

이제 [iOS](https://apps.apple.com/app/nocodb/id6845404260)와 [Android](https://play.google.com/store/apps/details?id=com.nocodb.app)에서 NocoDB를 만나보세요. 모든 뷰와 모든 레코드를 내 손안에서. NocoDB Cloud에서도, 자체 서버에서도 사용할 수 있습니다.

<img src="../assets/mobile.png" alt="휴대폰 다섯 대에 표시된 NocoDB. 캘린더, 칸반 보드, 대시보드, 레코드, 갤러리가 보입니다. iOS와 Android에서 사용 가능." width="720">

# 기여하기

[기여 가이드](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md)를 참고해 주세요.

# 왜 이것을 만들고 있나요?

대부분의 인터넷 비즈니스는 업무상 필요를 해결하기 위해 스프레드시트나 데이터베이스를 갖추고 있습니다. 스프레드시트는 매일 10억 명이 넘는 사람들이 함께 사용합니다. 그러나 컴퓨팅 측면에서 훨씬 강력한 도구인 데이터베이스에서는 그만한 속도로 일하기에 아직 한참 멀었습니다. 이를 SaaS로 해결하려는 시도는 형편없는 접근 제어, 벤더 종속, 데이터 종속, 갑작스러운 가격 변경, 그리고 무엇보다 앞으로 할 수 있는 일에 대한 보이지 않는 한계로 이어졌습니다.

# 우리의 미션

우리의 미션은 데이터베이스를 위한 가장 강력한 노코드 인터페이스를 전 세계 모든 인터넷 비즈니스가 사용할 수 있도록 제공하는 것입니다. 공정하고 지속 가능한 모델로 이 역량을 널리 보급함으로써 강력한 컴퓨팅 도구를 누구나 쓸 수 있게 하고, 10억 명이 넘는 사람들이 인터넷에서 과감하게 실험하고 만들어 내는 능력을 갖추도록 돕고자 합니다.

# 라이선스

<p>
이 프로젝트는 <a href="../../../LICENSE.md">Sustainable Use License</a>에 따라 라이선스가 부여됩니다.
</p>

# 기여자

기여해 주셔서 감사합니다! 커뮤니티의 모든 기여에 감사드립니다.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
