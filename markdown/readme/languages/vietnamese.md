<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese">
    <img src="../assets/banner.png" alt="NocoDB: xây dựng phần mềm vận hành doanh nghiệp của bạn. Cơ sở dữ liệu, ứng dụng nội bộ, tự động hóa và AI agent.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
Nền tảng no-code cho cơ sở dữ liệu, ứng dụng nội bộ, tự động hóa và AI agent.<br>
Chạy trên đám mây của chúng tôi hoặc trên máy chủ của riêng bạn.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese"><b>Trang web</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese"><b>Cộng đồng</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese"><b>Tài liệu</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Ngôn ngữ khác »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Một base CRM bán hàng trong NocoDB, đang mở ở chế độ xem lưới với danh sách các thương vụ">
</picture>

# NocoDB là gì?

Phần lớn công cụ nội bộ bắt đầu từ một bảng tính mà ai đó dùng đến lúc không còn đáp ứng nổi. NocoDB là nơi các nhóm xây dựng giải pháp thay thế, từng lớp một:

- **Cơ sở dữ liệu.** Bắt đầu với một bảng, liên kết nó với các bảng khác và xem cùng một tập bản ghi dưới dạng lưới, bảng kanban, lịch, thư viện ảnh hoặc biểu mẫu. Đổi chế độ xem, dữ liệu vẫn giữ nguyên.
- **Ứng dụng nội bộ.** Dựng các trang và dashboard trên nền các bảng cho chính những người dùng chúng, với biểu đồ lấy dữ liệu trực tiếp từ bản ghi.
- **Tự động hóa.** Bạn quyết định điều gì xảy ra với từng bản ghi: webhook, workflow và script sẽ lo phần việc lặp đi lặp lại.
- **AI.** Mô tả điều bạn cần bằng ngôn ngữ thường ngày và NocoAI sẽ tạo bảng, workflow và dashboard, đồng thời luôn hỏi lại trước khi thực hiện bất kỳ thao tác nào có thể làm mất dữ liệu. Các agent của riêng bạn cũng truy cập cùng dữ liệu đó qua máy chủ MCP tích hợp sẵn.

Bạn đang chạy PostgreSQL hoặc MySQL? Không cần nhập dữ liệu: chỉ việc kết nối cơ sở dữ liệu và xây dựng ngay trên các bảng thật. Đó vẫn là nguồn dữ liệu gốc duy nhất.

65k sao trên GitHub. Được 40,000+ công ty tin dùng.

# Tham gia cộng đồng

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Cài đặt

Để dùng thử NocoDB mà không cần cài đặt gì, hãy [bắt đầu miễn phí trên NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese).

## Một câu lệnh, trên máy chủ của bạn

Auto-upstall thiết lập NocoDB trên máy chủ Linux để chạy production. Công cụ này cài Docker nếu máy chưa có và tạo một stack Docker Compose gồm PostgreSQL và Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Lệnh trên khởi chạy NocoDB ở cổng 8080 mà không hỏi thêm gì. Để dùng HTTPS trên tên miền riêng, với chứng chỉ Let's Encrypt tự động gia hạn:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Bỏ `--quick` thì trình cài đặt sẽ hỏi tên miền và hỏi bạn muốn dùng PostgreSQL và Redis đi kèm hay các dịch vụ bạn đang chạy sẵn. Khi cần nâng cấp, chỉ việc chạy lại lệnh đó. Script cùng toàn bộ tham số nằm trong [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), còn các tệp Compose dựng sẵn cho cơ sở dữ liệu managed, chứng chỉ tùy chỉnh và CA riêng nằm trong [docker-compose/examples](../../../docker-compose/examples).

## Docker với SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker với PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Các cách khác

Để biết thêm các cách cài đặt khác, vui lòng xem [tài liệu của chúng tôi](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=vietnamese)

> Khi chạy trên máy cục bộ, truy cập NocoDB tại: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Ảnh chụp màn hình

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Lịch"></picture><br><b>Lịch</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Thư viện ảnh"></picture><br><b>Thư viện ảnh</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Biểu mẫu"></picture><br><b>Biểu mẫu</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Tính năng

### Cơ sở dữ liệu

- **Chế độ xem.** Lưới, thư viện ảnh, biểu mẫu, kanban, lịch, bản đồ, danh sách, dòng thời gian và Gantt, mỗi chế độ xem có bộ lọc, sắp xếp, nhóm và trường ẩn riêng. Khóa chế độ xem hoặc chia sẻ công khai, có thể kèm mật khẩu.
- **Kiểu trường.** Văn bản, văn bản dài và văn bản định dạng, số, tiền tệ, phần trăm, thời lượng, đánh giá, ngày tháng, lựa chọn đơn và lựa chọn nhiều, tệp đính kèm, người dùng, hộp kiểm, email, số điện thoại, URL, JSON, mã vạch và mã QR.
- **Quan hệ.** Liên kết bản ghi giữa các bảng, sau đó lấy giá trị sang bằng lookup và tổng hợp bằng rollup cùng công thức.
- **Trường tính toán.** Công thức với cả một thư viện hàm, nút bấm mở URL hoặc gọi webhook, cùng dấu thời gian tạo và sửa đổi lần cuối trên mọi bản ghi.
- **Chỉnh sửa như bảng tính.** Sao chép và dán cả vùng ô, kéo để điền, cập nhật nhiều bản ghi cùng lúc, hoàn tác và làm lại, đồng thời xem số tổng hợp ở cuối mỗi cột.
- **Biểu mẫu.** Chia sẻ biểu mẫu để thu thập bản ghi, điền sẵn nội dung qua đường liên kết, hoặc chuyển sang chế độ khảo sát để hỏi từng câu một.
- **Vai trò.** Chủ sở hữu, người tạo, người chỉnh sửa, người bình luận và người xem, thiết lập theo từng base.
- **Cộng tác.** Bình luận trên bản ghi, lịch sử ai đã thay đổi gì và thông báo.
- **Chia sẻ.** Chia sẻ cả một base hoặc chỉ một chế độ xem bằng liên kết công khai, và tải bất kỳ chế độ xem nào về dưới dạng CSV hoặc Excel.
- **Nhập dữ liệu.** Đưa dữ liệu vào từ Airtable, CSV, Excel hoặc JSON.
- **Công cụ schema.** Sơ đồ quan hệ của mọi bảng, cùng khả năng nhân bản bảng và base chỉ với một cú nhấp.
- **Tiện lợi hằng ngày.** Tìm kiếm trong chế độ xem, nhảy đến bất cứ đâu bằng bảng lệnh, và làm việc ở giao diện sáng hoặc tối với 40 ngôn ngữ.

### Ứng dụng nội bộ

- **Giao diện.** Dựng các trang trên nền các bảng cho từng nhóm sử dụng chúng, và chọn ai được xem gì.
- **Dashboard.** Ô số liệu cùng biểu đồ cột, đường, tròn và vành khuyên, lấy dữ liệu trực tiếp từ bản ghi của bạn.
- **Tài liệu.** Soạn tài liệu ngay bên cạnh các bảng mà chúng mô tả.

### Cơ sở dữ liệu của riêng bạn

- Kết nối PostgreSQL, MySQL, SQL Server hoặc Oracle làm nguồn dữ liệu và làm việc trực tiếp trên các bảng đang chạy, song song với các bảng do NocoDB quản lý.

### Tự động hóa và tích hợp

- **Workflow và script.** Nối các trigger và hành động thành chuỗi mà không cần viết code, hoặc viết script khi bạn cần kiểm soát nhiều hơn.
- **Webhook** khi thêm, cập nhật và xóa bản ghi.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio và WhatsApp.
- **Email:** SMTP, AWS SES và MailerSend.
- **Lưu trữ:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 và các dịch vụ tương thích S3 khác.

### API và AI agent

- **NocoAI.** Mô tả điều bạn cần bằng ngôn ngữ thường ngày và nó sẽ tạo bảng, workflow và dashboard, đồng thời luôn hỏi lại trước khi thực hiện bất kỳ thao tác nào có thể làm mất dữ liệu.
- **Máy chủ MCP** để Claude, Cursor và các AI agent khác có thể đọc và ghi vào base của bạn.
- **REST API** cho mọi bảng, kèm tài liệu Swagger được tạo tự động và API token.
- **NocoDB SDK** cho JavaScript và TypeScript.

### Bảo mật và quản trị

- **Phân quyền.** Phân quyền ở cấp bảng, trường và hàng, bổ sung cho các vai trò.
- **SSO và nhật ký kiểm toán.** Đăng nhập một lần, cùng nhật ký ghi lại ai đã làm gì.

### Ứng dụng di động

NocoDB đã có mặt trên [iOS](https://apps.apple.com/app/nocodb/id6845404260) và [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): mọi chế độ xem và mọi bản ghi nằm gọn trong túi bạn, trên NocoDB Cloud hoặc máy chủ của riêng bạn.

<img src="../assets/mobile.png" alt="NocoDB trên năm chiếc điện thoại, hiển thị lịch, bảng kanban, dạng lưới, dashboard và thư viện ảnh. Đã có trên iOS và Android." width="720">

# Đóng góp

Vui lòng tham khảo [Hướng dẫn đóng góp](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Vì sao chúng tôi xây dựng sản phẩm này?

Hầu hết doanh nghiệp internet đều dùng bảng tính hoặc cơ sở dữ liệu để giải quyết nhu cầu kinh doanh của mình. Mỗi ngày có hơn một tỷ người cùng cộng tác trên bảng tính. Thế nhưng chúng ta vẫn còn rất xa mới làm việc được với tốc độ tương tự trên cơ sở dữ liệu, vốn là công cụ mạnh hơn nhiều về mặt tính toán. Những nỗ lực giải quyết vấn đề này bằng các sản phẩm SaaS lại kéo theo cơ chế phân quyền tồi tệ, sự phụ thuộc vào nhà cung cấp, dữ liệu bị khóa chặt, giá cả thay đổi đột ngột và quan trọng nhất là một tấm trần vô hình giới hạn những gì có thể làm được trong tương lai.

# Sứ mệnh của chúng tôi

Sứ mệnh của chúng tôi là mang đến giao diện no-code mạnh mẽ nhất cho cơ sở dữ liệu, để mọi doanh nghiệp internet trên khắp thế giới đều có thể sử dụng. Bằng cách phổ biến rộng rãi năng lực này theo một mô hình công bằng và bền vững, chúng tôi mong muốn đưa các công cụ tính toán mạnh mẽ đến với tất cả mọi người và giúp hơn một tỷ người có được khả năng mày mò, sáng tạo vượt bậc trên internet.

# Giấy phép

<p>
Dự án này được cấp phép theo <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Những người đóng góp

Cảm ơn những đóng góp của các bạn! Chúng tôi trân trọng mọi đóng góp từ cộng đồng.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
