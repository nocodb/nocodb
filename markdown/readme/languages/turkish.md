<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish">
    <img src="../assets/banner.png" alt="NocoDB: işinizi yürüten yazılımı kendiniz geliştirin. Veritabanları, kurum içi uygulamalar, otomasyonlar ve yapay zekâ ajanları.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
Veritabanları, kurum içi uygulamalar, otomasyonlar ve yapay zekâ ajanları için no-code platform.<br>
Bizim bulutumuzda ya da kendi sunucularınızda çalıştırın.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish"><b>Web Sitesi</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish"><b>Topluluk</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish"><b>Dokümantasyon</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Diğer diller »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB'de bir satış CRM base'i; anlaşmaların grid görünümü açık">
</picture>

# NocoDB nedir?

Kurum içi araçların çoğu, artık yetmez hâle gelmiş bir elektronik tablo olarak başlar. NocoDB, ekiplerin onun yerini alacak çözümü katman katman kurduğu yerdir:

- **Veritabanı.** Bir tabloyla başlayın, diğer tablolara bağlayın ve aynı kayıtlara grid, kanban panosu, takvim, galeri ya da form olarak bakın. Veriyi değil, görünümü değiştirin.
- **Kurum içi uygulamalar.** Tabloların üzerine, onları kullanan kişiler için sayfalar ve dashboard'lar kurun; grafikler veriyi doğrudan kayıtlardan canlı olarak okur.
- **Otomasyonlar.** Her kayda ne olacağına siz karar verin: angarya işleri webhook'lar, iş akışları ve script'ler halleder.
- **Yapay zekâ.** İhtiyacınızı düz bir dille anlatın; NocoAI tabloları, iş akışlarını ve dashboard'ları oluştursun. Geri dönüşü olmayan her işlemden önce size sorar. Kendi ajanlarınız da aynı veriye yerleşik MCP sunucusu üzerinden erişir.

Zaten PostgreSQL veya MySQL mi kullanıyorsunuz? İçe aktarmayla uğraşmayın: veritabanınızı bağlayın ve gerçek tabloların üzerine inşa edin. Tek doğruluk kaynağı yine o olur.

GitHub'da 65k yıldız. 40,000+ şirketin güvendiği platform.

# Topluluğumuza Katılın

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Kurulum

NocoDB'yi hiçbir şey kurmadan denemek için [NocoDB Cloud'da ücretsiz başlayın](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish).

## Tek komut, kendi sunucularınız

Auto-upstall, NocoDB'yi bir Linux sunucusuna üretim ortamına hazır şekilde kurar. Docker yoksa yükler ve PostgreSQL ile Redis içeren bir Docker Compose yığını oluşturur.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Bu komut, hiçbir soru sormadan NocoDB'yi 8080 portunda başlatır. Kendi alan adınızda HTTPS ve kendiliğinden yenilenen bir Let's Encrypt sertifikası için:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

`--quick` bayrağını kaldırırsanız kurulum aracı alan adını ve birlikte gelen PostgreSQL ile Redis'i mi yoksa hâlihazırda çalıştırdıklarınızı mı kullanacağınızı sorar. Yükseltmek için aynı komutu daha sonra yeniden çalıştırın. Script ve tüm bayrakları [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall) dizininde; yönetilen veritabanları, özel sertifikalar ve özel CA'lar için hazır Compose dosyaları ise [docker-compose/examples](../../../docker-compose/examples) dizininde yer alır.

## SQLite ile Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## PostgreSQL ile Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Diğer Yöntemler

Diğer kurulum yöntemleri için lütfen [dokümantasyonumuza](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=turkish) göz atın.

> Yerelde çalıştırırken nocodb'ye şu adresten erişebilirsiniz: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Ekran Görüntüleri

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Takvim"></picture><br><b>Takvim</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galeri"></picture><br><b>Galeri</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Form"></picture><br><b>Form</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Özellikler

### Veritabanı

- **Görünümler.** Grid, galeri, form, kanban, takvim, harita, liste, zaman çizelgesi ve Gantt; her birinin kendi filtreleri, sıralamaları, gruplaması ve gizli alanları vardır. Bir görünümü kilitleyin ya da isterseniz parola koyarak herkese açık paylaşın.
- **Alan türleri.** Metin, uzun metin ve zengin metin, sayı, para birimi, yüzde, süre, derecelendirme, tarih, tekli ve çoklu seçim, ek dosya, kullanıcı, onay kutusu, e-posta, telefon, URL, JSON, barkod ve QR kod.
- **İlişkiler.** Tablolar arasında kayıtları birbirine bağlayın; ardından lookup ile değerleri çekin, rollup ve formüllerle özetleyin.
- **Hesaplanan alanlar.** Zengin bir fonksiyon kütüphanesine sahip formüller, URL açan ya da webhook tetikleyen düğmeler ve her kayıtta oluşturulma ve son değiştirilme zaman damgaları.
- **Elektronik tablo gibi düzenleme.** Aralıkları kopyalayıp yapıştırın, sürükleyerek doldurun, birçok kaydı tek seferde güncelleyin, geri alın ve yineleyin; her sütunun altında toplamları görün.
- **Formlar.** Kayıt toplamak için bir form paylaşın, bağlantı üzerinden önceden doldurun ya da soruları tek tek sormak için anket moduna geçin.
- **Roller.** Sahip, oluşturucu, düzenleyici, yorumcu ve görüntüleyici; her base için ayrı ayrı atanır.
- **İş birliği.** Kayıtlara yorumlar, kimin neyi değiştirdiğini gösteren geçmiş ve bildirimler.
- **Paylaşım.** Bir base'in tamamını ya da tek bir görünümü herkese açık bağlantıyla paylaşın; istediğiniz görünümü CSV veya Excel olarak indirin.
- **İçe aktarma.** Verilerinizi Airtable, CSV, Excel veya JSON'dan getirin.
- **Şema araçları.** Tüm tabloları gösteren bir ilişki diyagramı ve tabloları ve base'leri tek tıkla çoğaltma.
- **Gündelik kolaylıklar.** Görünüm içinde arama yapın, komut paletiyle istediğiniz yere atlayın ve açık ya da koyu modda, 40 dilde çalışın.

### Kurum içi uygulamalar

- **Arayüzler.** Tablolarınızın üzerine, onları kullanan her ekip için sayfalar kurun ve kimin neyi göreceğini belirleyin.
- **Dashboard'lar.** Sayı kutucukları ile çubuk, çizgi, pasta ve halka grafikler; veriyi doğrudan kayıtlarınızdan canlı olarak okur.
- **Dokümanlar.** Dokümanlarınızı, anlattıkları tabloların hemen yanında yazın.

### Kendi veritabanınız

- PostgreSQL, MySQL, SQL Server veya Oracle'ı veri kaynağı olarak bağlayın ve NocoDB'nin yönettiği tabloların yanında kendi canlı tablolarınız üzerinde çalışın.

### Otomasyonlar ve entegrasyonlar

- **İş akışları ve script'ler.** Tetikleyicileri ve eylemleri kod yazmadan birbirine bağlayın ya da daha fazla kontrole ihtiyaç duyduğunuzda bir script yazın.
- Kayıt ekleme, güncelleme ve silme işlemlerinde **webhook'lar**.
- **Sohbet:** Slack, Discord, Mattermost, Microsoft Teams, Twilio ve WhatsApp.
- **E-posta:** SMTP, AWS SES ve MailerSend.
- **Depolama:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 ve S3 uyumlu diğer servisler.

### API'ler ve yapay zekâ ajanları

- **NocoAI.** İhtiyacınızı düz bir dille anlatın; tabloları, iş akışlarını ve dashboard'ları o oluştursun. Geri dönüşü olmayan her işlemden önce size sorar.
- Claude, Cursor ve diğer yapay zekâ ajanlarının base'lerinizi okuyup yazabilmesi için **MCP sunucusu**.
- Her tablo için **REST API'leri**; otomatik oluşturulan Swagger dokümantasyonu ve API token'larıyla birlikte.
- JavaScript ve TypeScript için **NocoDB SDK**.

### Güvenlik ve yönetim

- **İzinler.** Rollere ek olarak tablo, alan ve satır düzeyinde izinler.
- **SSO ve denetim kayıtları.** Tek oturum açma ve kimin ne yaptığını gösteren bir kayıt.

### Mobil uygulamalar

NocoDB artık [iOS](https://apps.apple.com/app/nocodb/id6845404260) ve [Android](https://play.google.com/store/apps/details?id=com.nocodb.app)'de: her görünüm ve her kayıt cebinizde; ister NocoDB Cloud'da ister kendi sunucunuzda.

<img src="../assets/mobile.png" alt="Beş telefonda NocoDB: takvim, kanban panosu, tablo, gösterge paneli ve galeri. Artık iOS ve Android'de." width="720">

# Katkıda Bulunma

Lütfen [Katkı Rehberi](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md)'ne göz atın.

# Bunu neden geliştiriyoruz?

İnternet şirketlerinin çoğu, iş ihtiyaçlarını karşılamak için ya bir elektronik tabloya ya da bir veritabanına başvurur. Elektronik tabloları her gün bir milyardan fazla insan birlikte çalışarak kullanıyor. Oysa işlem gücü açısından çok daha güçlü araçlar olan veritabanlarında benzer bir hızla çalışmaktan hâlâ çok uzağız. Bu sorunu SaaS ürünleriyle çözme girişimleri berbat erişim denetimleri, sağlayıcıya bağımlılık, veri kilitlenmesi, ani fiyat değişiklikleri ve hepsinden önemlisi, gelecekte nelerin mümkün olabileceğine dair görünmez bir tavan anlamına geldi.

# Misyonumuz

Misyonumuz, veritabanları için en güçlü no-code arayüzü sunmak ve bunu dünyadaki her internet şirketinin erişimine açmaktır. Bu imkânı adil ve sürdürülebilir bir model altında herkese ulaştırarak güçlü bilgi işlem araçlarına erişimi demokratikleştirmeyi ve bir milyardan fazla insanın internette özgürce deneyip üretme becerisi kazanmasını sağlamayı hedefliyoruz.

# Lisans

<p>
Bu proje <a href="../../../LICENSE.md">Sustainable Use License</a> kapsamında lisanslanmıştır.
</p>

# Katkıda Bulunanlar

Katkılarınız için teşekkürler! Topluluktan gelen her katkı bizim için çok değerli.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
