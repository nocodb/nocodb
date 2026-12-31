<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi">
    <img src="../assets/banner.png" alt="NocoDB: वह सॉफ़्टवेयर बनाएँ जिस पर आपका बिज़नेस चलता है। डेटाबेस, इंटरनल ऐप्स, ऑटोमेशन और AI एजेंट।">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
डेटाबेस, इंटरनल ऐप्स, ऑटोमेशन और AI एजेंट के लिए नो-कोड प्लेटफ़ॉर्म।<br>
इसे हमारे क्लाउड पर चलाएँ या अपने सर्वर पर।
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi"><b>वेबसाइट</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi"><b>कम्युनिटी</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi"><b>डॉक्यूमेंटेशन</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>अन्य भाषाएँ »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB में एक सेल्स CRM बेस, जिसमें डील्स का ग्रिड व्यू खुला है">
</picture>

# NocoDB क्या है?

ज़्यादातर इंटरनल टूल्स की शुरुआत एक ऐसी स्प्रेडशीट से होती है जो समय के साथ छोटी पड़ गई। NocoDB वह जगह है जहाँ टीमें उसकी जगह लेने वाला टूल बनाती हैं, एक-एक परत जोड़कर:

- **डेटाबेस।** एक टेबल से शुरू करें, उसे दूसरी टेबल से लिंक करें, और उन्हीं रिकॉर्ड को ग्रिड, kanban बोर्ड, कैलेंडर, गैलरी या फ़ॉर्म के रूप में देखें। व्यू बदलिए, डेटा नहीं।
- **इंटरनल ऐप्स।** टेबल के ऊपर उन लोगों के लिए पेज और डैशबोर्ड बनाएँ जो उन्हें इस्तेमाल करते हैं, ऐसे चार्ट के साथ जो सीधे रिकॉर्ड से लाइव डेटा दिखाते हैं।
- **ऑटोमेशन।** तय करें कि हर रिकॉर्ड के साथ क्या होना चाहिए: webhook, वर्कफ़्लो और स्क्रिप्ट रोज़मर्रा का झंझट भरा काम सँभाल लेते हैं।
- **AI।** अपनी ज़रूरत सीधे-सादे शब्दों में बताइए और NocoAI टेबल, वर्कफ़्लो और डैशबोर्ड बना देता है, और डेटा मिटाने या बिगाड़ने वाला कोई भी कदम उठाने से पहले आपसे पूछता है। आपके अपने एजेंट बिल्ट-इन MCP सर्वर के ज़रिए उसी डेटा तक पहुँचते हैं।

पहले से PostgreSQL या MySQL चला रहे हैं? इम्पोर्ट की ज़रूरत ही नहीं: डेटाबेस कनेक्ट करें और असली टेबल पर ही काम शुरू करें। सोर्स ऑफ़ ट्रुथ वही बना रहता है।

GitHub पर 65k स्टार। 40,000+ कंपनियों का भरोसा।

# हमारी कम्युनिटी से जुड़ें

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# इंस्टॉलेशन

कुछ भी इंस्टॉल किए बिना NocoDB आज़माने के लिए [NocoDB Cloud पर मुफ़्त में शुरू करें](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi)।

## एक कमांड, आपके अपने सर्वर

Auto-upstall किसी Linux सर्वर पर NocoDB को प्रोडक्शन के लिए तैयार करता है। Docker मौजूद न हो तो उसे इंस्टॉल करता है और PostgreSQL और Redis के साथ एक Docker Compose स्टैक जनरेट करता है।

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

इससे NocoDB बिना कोई सवाल पूछे पोर्ट 8080 पर शुरू हो जाता है। अपने डोमेन पर HTTPS के लिए, अपने-आप रिन्यू होने वाले Let's Encrypt सर्टिफ़िकेट के साथ:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

`--quick` हटा दें तो इंस्टॉलर डोमेन पूछता है, और यह भी कि साथ आने वाले PostgreSQL और Redis इस्तेमाल करने हैं या वे जो आप पहले से चला रहे हैं। अपग्रेड करने के लिए बाद में यही कमांड दोबारा चलाएँ। स्क्रिप्ट और उसके सभी फ़्लैग [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall) में हैं, और मैनेज्ड डेटाबेस, कस्टम सर्टिफ़िकेट और प्राइवेट CA के लिए तैयार Compose फ़ाइलें [docker-compose/examples](../../../docker-compose/examples) में हैं।

## SQLite के साथ Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## PostgreSQL के साथ Docker

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## अन्य तरीक़े

इंस्टॉलेशन के और तरीक़ों के लिए [हमारा डॉक्यूमेंटेशन](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hindi) देखें।

> लोकल मशीन पर चलाते समय nocodb खोलने के लिए यहाँ जाएँ: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# स्क्रीनशॉट

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="कैलेंडर"></picture><br><b>कैलेंडर</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="गैलरी"></picture><br><b>गैलरी</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="फ़ॉर्म"></picture><br><b>फ़ॉर्म</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="डैशबोर्ड"></picture><br><b>डैशबोर्ड</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# फ़ीचर्स

### डेटाबेस

- **व्यू।** ग्रिड, गैलरी, फ़ॉर्म, kanban, कैलेंडर, मैप, लिस्ट, टाइमलाइन और Gantt, हर एक के अपने फ़िल्टर, सॉर्ट, ग्रुपिंग और छिपे हुए फ़ील्ड के साथ। किसी व्यू को लॉक करें, या चाहें तो पासवर्ड लगाकर उसे सार्वजनिक रूप से शेयर करें।
- **फ़ील्ड टाइप।** टेक्स्ट, लॉन्ग और रिच टेक्स्ट, नंबर, करेंसी, प्रतिशत, अवधि, रेटिंग, तारीख़, सिंगल और मल्टी सेलेक्ट, अटैचमेंट, यूज़र, चेकबॉक्स, ईमेल, फ़ोन, URL, JSON, बारकोड और QR कोड।
- **रिलेशन।** अलग-अलग टेबल के रिकॉर्ड आपस में लिंक करें, फिर लुकअप से वैल्यू खींचें और रोलअप व फ़ॉर्मूला से उनका सार निकालें।
- **कंप्यूटेड फ़ील्ड।** फ़ंक्शन की पूरी लाइब्रेरी वाले फ़ॉर्मूला, URL खोलने या webhook चलाने वाले बटन, और हर रिकॉर्ड पर बनाए जाने और आख़िरी बार बदले जाने का समय।
- **स्प्रेडशीट जैसी एडिटिंग।** रेंज कॉपी-पेस्ट करें, ड्रैग करके भरें, एक साथ कई रिकॉर्ड अपडेट करें, अनडू और रीडू करें, और हर कॉलम के नीचे टोटल देखें।
- **फ़ॉर्म।** रिकॉर्ड जुटाने के लिए फ़ॉर्म शेयर करें, लिंक से उसे पहले से भर दें, या एक बार में एक सवाल पूछने के लिए सर्वे मोड पर स्विच करें।
- **रोल।** ओनर, क्रिएटर, एडिटर, कमेंटर और व्यूअर, हर बेस के लिए अलग से तय।
- **कोलैबोरेशन।** रिकॉर्ड पर कमेंट, किसने क्या बदला इसकी हिस्ट्री, और नोटिफ़िकेशन।
- **शेयरिंग।** पूरा बेस या कोई एक व्यू पब्लिक लिंक से शेयर करें, और किसी भी व्यू को CSV या Excel के रूप में डाउनलोड करें।
- **इम्पोर्ट।** Airtable, CSV, Excel या JSON से डेटा लाएँ।
- **स्कीमा टूल्स।** हर टेबल का रिलेशनशिप डायग्राम, और एक क्लिक में टेबल व बेस का डुप्लिकेट।
- **रोज़मर्रा की सहूलियत।** व्यू के अंदर सर्च करें, कमांड पैलेट से कहीं भी पहुँचें, और लाइट या डार्क मोड में 40 भाषाओं में काम करें।

### इंटरनल ऐप्स

- **इंटरफ़ेस।** अपनी टेबल के ऊपर उन्हें इस्तेमाल करने वाली हर टीम के लिए पेज बनाएँ, और तय करें कि कौन क्या देखेगा।
- **डैशबोर्ड।** नंबर टाइल और बार, लाइन, पाई व डोनट चार्ट, जो सीधे आपके रिकॉर्ड से लाइव डेटा दिखाते हैं।
- **डॉक्स।** डॉक्यूमेंट उन्हीं टेबल के साथ लिखें जिनके बारे में वे हैं।

### आपका अपना डेटाबेस

- PostgreSQL, MySQL, SQL Server या Oracle को डेटा सोर्स के रूप में कनेक्ट करें और NocoDB की मैनेज की हुई टेबल के साथ-साथ अपनी लाइव टेबल पर काम करें।

### ऑटोमेशन और इंटीग्रेशन

- **वर्कफ़्लो और स्क्रिप्ट।** बिना कोड के ट्रिगर और एक्शन की कड़ियाँ जोड़ें, या ज़्यादा कंट्रोल चाहिए तो स्क्रिप्ट लिखें।
- रिकॉर्ड इन्सर्ट, अपडेट और डिलीट होने पर **Webhook**।
- **चैट:** Slack, Discord, Mattermost, Microsoft Teams, Twilio और WhatsApp।
- **ईमेल:** SMTP, AWS SES और MailerSend।
- **स्टोरेज:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 और अन्य S3-कम्पैटिबल सर्विस।

### API और AI एजेंट

- **NocoAI।** अपनी ज़रूरत सीधे-सादे शब्दों में बताइए और यह टेबल, वर्कफ़्लो और डैशबोर्ड बना देता है, और डेटा मिटाने या बिगाड़ने वाला कोई भी कदम उठाने से पहले आपसे पूछता है।
- **MCP सर्वर**, ताकि Claude, Cursor और दूसरे AI एजेंट आपके बेस पढ़ और उनमें लिख सकें।
- हर टेबल के लिए **REST API**, अपने-आप जनरेट होने वाले Swagger डॉक्यूमेंटेशन और API टोकन के साथ।
- JavaScript और TypeScript के लिए **NocoDB SDK**।

### सिक्योरिटी और एडमिनिस्ट्रेशन

- **परमिशन।** रोल के ऊपर टेबल, फ़ील्ड और रो-लेवल परमिशन।
- **SSO और ऑडिट लॉग।** सिंगल साइन-ऑन, और किसने क्या किया इसका लॉग।

### मोबाइल ऐप्स

NocoDB अब [iOS](https://apps.apple.com/app/nocodb/id6845404260) और [Android](https://play.google.com/store/apps/details?id=com.nocodb.app) पर उपलब्ध है: हर व्यू और हर रिकॉर्ड आपकी जेब में, NocoDB Cloud पर या आपके अपने सर्वर पर।

<img src="../assets/mobile.png" alt="पाँच फ़ोन पर NocoDB, जिनमें कैलेंडर, kanban बोर्ड, डैशबोर्ड, रिकॉर्ड और गैलरी दिख रहे हैं। iOS और Android पर उपलब्ध।" width="720">

# योगदान

कृपया [कॉन्ट्रिब्यूशन गाइड](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md) देखें।

# हम इसे क्यों बना रहे हैं?

ज़्यादातर इंटरनेट बिज़नेस अपनी ज़रूरतें पूरी करने के लिए या तो स्प्रेडशीट का सहारा लेते हैं या डेटाबेस का। एक अरब से ज़्यादा लोग हर दिन मिल-जुलकर स्प्रेडशीट पर काम करते हैं। लेकिन डेटाबेस पर उसी रफ़्तार से काम करने से हम अभी बहुत दूर हैं, जबकि कंप्यूटिंग के मामले में डेटाबेस कहीं ज़्यादा ताक़तवर टूल हैं। SaaS प्रोडक्ट के ज़रिए इसे हल करने की कोशिशों का नतीजा रहा है बेहद कमज़ोर एक्सेस कंट्रोल, वेंडर लॉक-इन, डेटा लॉक-इन, अचानक बदलती क़ीमतें और सबसे अहम, भविष्य की संभावनाओं पर एक अदृश्य सीमा।

# हमारा मिशन

हमारा मिशन डेटाबेस के लिए सबसे दमदार नो-कोड इंटरफ़ेस देना है, जो दुनिया के हर इंटरनेट बिज़नेस की पहुँच में हो। इस क्षमता को एक निष्पक्ष और टिकाऊ मॉडल के तहत सबके लिए उपलब्ध कराकर हम ताक़तवर कंप्यूटिंग टूल तक पहुँच को लोकतांत्रिक बनाना चाहते हैं, ताकि एक अरब से ज़्यादा लोग इंटरनेट पर खुलकर प्रयोग करने और नई चीज़ें बनाने की क़ाबिलियत हासिल कर सकें।

# लाइसेंस

<p>
यह प्रोजेक्ट <a href="../../../LICENSE.md">Sustainable Use License</a> के तहत लाइसेंस्ड है।
</p>

# कॉन्ट्रिब्यूटर

आपके योगदान के लिए धन्यवाद! हम कम्युनिटी के हर योगदान की क़द्र करते हैं।

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
