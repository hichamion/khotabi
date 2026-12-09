# الخطب الهشامية: تطبيق Google Apps Script

تطبيق ويب خاص بحسابك على Google، يولّد الخطبة بـ Gemini ويحفظها كملف Google Doc.

## الملفات
- `Code.gs`: المنطق (التوليد، الحفظ في درايف).
- `Index.html`: واجهة النموذج.
- `Prompt.gs`: موجّه النظام، **مولّد تلقائياً** من التطبيق: `node apps-script/build.mjs`.
- `appsscript.json`: الصلاحيات وإعداد تطبيق الويب.

## الإعداد
1. افتح https://script.google.com وأنشئ مشروعاً جديداً وسمّه «الخطب الهشامية».
2. أنشئ الملفات: `Code.gs` و`Prompt.gs` و`Index.html` (ملفات HTML) بمحتوياتها من هذا المجلد. وفي Project Settings فعّل «Show appsscript.json manifest» واستبدل محتواه بملف `appsscript.json`.
3. مفتاح Gemini: أنشئه من Google AI Studio. ثم في Project Settings ← Script Properties أضف:
   - `GEMINI_KEY`: المفتاح (إلزامي).
   - `MODEL`: اسم النموذج من وثائق Gemini API (الافتراضي `gemini-2.5-flash`).
   - `TEMPLATE_ID`: معرّف قالب الخطبة في درايف (اختياري، ليحافظ على الترويسة والأعمدة).
   - `FOLDER_ID`: معرّف مجلد «khotabi» في درايف (اختياري).
4. Deploy ← New deployment ← نوع Web app. Execute as: Me. Who has access: Only myself. ثم افتح الرابط.
5. عند أول تشغيل ستطلب Google الموافقة على الصلاحيات.

## ملاحظات
- المفتاح لا يدخل المستودع ولا الكود، ويبقى في Script Properties.
- اشتراك Gemini في التطبيقات لا يعطي مفتاح API، والمفتاح يُحاسب حسب الاستخدام.
- الشروط التي يفحصها التطبيق الأصلي (الطول والترويسة) غير مفحوصة هنا بعد، فراجع الخطبة قبل الإلقاء.
- لم تُختبر هذه النسخة بعد.
