# سيرفر المستودع المحلي (PocketBase)

نفس التطبيق، بس الداتا على كمبيوتر الشركة بدل Supabase.

## المجلد على OneDrive (`OneDrive\depo-sunucu`)
- `pocketbase.exe`: السيرفر (v0.40.6 من github.com/pocketbase/pocketbase)
- `pb_hooks\`: العمليات الآمنة (خصم المخزون، التحضير، وضع الفاتورة على الرف، سجل الحركات)
- `pb_migrations\`: الجداول (docs، hareket، ورول المستخدمين)
- `pb_public\`: التطبيق نفسه (نسخة من depo-app، بس `config.js` بيقول pocketbase)
- `Depo sunucu baslat.bat`: بيشغّل السيرفر على بورت 8770
- `yedek\depo-yedek.zip`: آخر نسخة احتياطية (كل ليلة الساعة 3:30، بتنكتب فوق القديمة)

**الداتا نفسها** بـ `C:\depo-veri` على الكمبيوتر يلي شغّال عليه السيرفر، مو بـ OneDrive، لأن OneDrive ممكن يخرّب ملف قاعدة بيانات مفتوح.

## أول مرة
1. شغّل `Depo sunucu baslat.bat`.
2. أول تشغيل بيفتح رابط لعمل حساب المدير (superuser). إذا ما انفتح، افتح `http://127.0.0.1:8770/_/`.
3. من لوحة الإدارة ← `users` ← New record: إيميل وكلمة سر لكل موظف، و`rol`:
   - `yonetici`: كل شي (رفوف، طلبات، فواتير، استيراد، حذف)
   - `isci`: مال kabul، وضع على الرف، تحضير الطلبات
4. نقل الداتا القديمة: بالنسخة الأونلاين (GitHub) ← Ana sayfa ← «Verileri indir»، وبعدين بنسخة السيرفر ← «İndirilen dosyayı depo sunucusuna yükle».

## التحديث
انسخ ملفات التطبيق الجديدة لـ `pb_public` (بدون `config.js`)، و`pb_hooks` / `pb_migrations` إذا تغيّروا، وأعد تشغيل السيرفر.
