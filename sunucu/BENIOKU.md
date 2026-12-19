# سيرفر المستودع المحلي (PocketBase)

نفس التطبيق، بس الداتا على كمبيوتر الشركة بدل Supabase.

## المجلد على OneDrive (`OneDrive\depo-sunucu`)
- `pocketbase.exe`: السيرفر (v0.40.6 من github.com/pocketbase/pocketbase)
- `pb_hooks\`: العمليات الآمنة (خصم المخزون، التحضير، وضع الفاتورة على الرف، سجل الحركات)
- `pb_migrations\`: الجداول (docs، hareket، ورول المستخدمين)
- `pb_public\`: التطبيق نفسه (نسخة من depo-app، بس `config.js` بيقول pocketbase)
- `Depo sunucu baslat.bat`: بيشغّل السيرفر على بورت 8770 (بس من نفس الكمبيوتر، والباقي عن طريق Tailscale)
- `Depo HTTPS ac.bat`: بينعمل مرة وحدة، بيفتح السيرفر بـ HTTPS لأجهزة Tailscale بس
- `yedek\depo-yedek.zip`: آخر نسخة احتياطية (كل ليلة الساعة 3:30، بتنكتب فوق القديمة)

**الداتا نفسها** بـ `C:\depo-veri` على الكمبيوتر يلي شغّال عليه السيرفر، مو بـ OneDrive، لأن OneDrive ممكن يخرّب ملف قاعدة بيانات مفتوح.

## أول مرة
1. شغّل `Depo sunucu baslat.bat`.
2. أول تشغيل بيفتح رابط لعمل حساب المدير (superuser). إذا ما انفتح، افتح `http://127.0.0.1:8770/_/`.
3. من لوحة الإدارة ← `users` ← New record: إيميل وكلمة سر لكل موظف، و`rol`:
   - `yonetici`: كل شي (رفوف، طلبات، فواتير، استيراد، حذف)
   - `isci`: مال kabul، وضع على الرف، تحضير الطلبات
4. نقل الداتا القديمة: بالنسخة الأونلاين (GitHub) ← Ana sayfa ← «Verileri indir»، وبعدين بنسخة السيرفر ← «İndirilen dosyayı depo sunucusuna yükle».

## HTTPS والتلفونات (Tailscale)
السيرفر ما بيقبل اتصال من الشبكة مباشرة؛ التلفونات بتوصل عن طريق Tailscale، والكاميرا بتشتغل لأنه الرابط HTTPS.
1. اعمل حساب ع tailscale.com (بحساب Google أو Microsoft).
2. لوحة Tailscale ← DNS: فعّل **MagicDNS** و **HTTPS Certificates**.
3. نزّل Tailscale على كمبيوتر السيرفر وسجّل دخول.
4. شغّل `Depo HTTPS ac.bat` مرة وحدة؛ بيطبع الرابط `https://<اسم-الكمبيوتر>.<...>.ts.net`.
5. على كل تلفون: نزّل Tailscale من المتجر، سجّل دخول بنفس الحساب، وافتح الرابط وثبّت التطبيق.
6. موظف ترك الشغل: احذف جهازه من لوحة Tailscale، وعطّل حسابه بلوحة السيرفر.

## التحديث
انسخ ملفات التطبيق الجديدة لـ `pb_public` (بدون `config.js`)، و`pb_hooks` / `pb_migrations` إذا تغيّروا، وأعد تشغيل السيرفر.
