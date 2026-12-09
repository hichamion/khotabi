// الخطب الهشامية: تطبيق Google Apps Script مستقل.
// يولّد الخطبة بـ Gemini API بموجّه النظام نفسه المستعمل في التطبيق، ويحفظها كملف Google Doc.
// الإعداد في ملف README.md. المفاتيح تُحفظ في Script Properties فقط، ولا تُكتب في هذا الملف.

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('الخطب الهشامية')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getConfig_() {
  const p = PropertiesService.getScriptProperties();
  const key = p.getProperty('GEMINI_KEY');
  if (!key) throw new Error('أضف GEMINI_KEY في Project Settings ← Script Properties.');
  return {
    key: key,
    model: p.getProperty('MODEL') || 'gemini-2.5-flash',
    templateId: p.getProperty('TEMPLATE_ID') || '',
    folderId: p.getProperty('FOLDER_ID') || '',
  };
}

// form: { topic, dateISO, styleMode, notes }
function generateKhutba(form) {
  if (!form || !form.topic || !form.dateISO) throw new Error('أدخل عنوان الخطبة والتاريخ.');
  const cfg = getConfig_();
  const dateDMY = toDMY_(form.dateISO);
  const text = callGemini_(cfg, buildUserMessage_(form, dateDMY));
  const url = saveAsDoc_(cfg, form.topic, dateDMY, text);
  return { url: url, chars: text.length };
}

function toDMY_(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error('صيغة التاريخ غير صحيحة.');
  return m[3] + '-' + m[2] + '-' + m[1];
}

const STYLE_LABELS_ = {
  auto: 'تنويع حر يستلهم من النماذج دون قالب واحد متكرر.',
  realistic: 'ركّز على الواقع المعاش للجالية المسلمة في أوروبا والغربة والأسرة والعمل.',
  spiritual: 'نبرة إيمانية رقائقية تلامس القلوب، مع استحضار الآخرة ومراقبة الله.',
  quranic: 'تأصيل قرآني تحليلي ينطلق من تدبر الآيات ويربطها بالواقع.',
  educational: 'أسلوب تربوي أسري حواري قريب من الشباب والآباء والأبناء.',
  narrative: 'أسلوب قصصي: ابدأ بقصة أو موقف واقعي قصير يلخّص الموضوع، ثم استخلص منه العبرة.',
  contemplative: 'أسلوب تأملي: وقفات هادئة تتأمل في الآيات وفي النفس، بلغة رقيقة تدعو إلى المحاسبة.',
  preachy: 'أسلوب وعظي: خطاب مباشر يحثّ على العمل ويحذّر من التقصير، بعبارات قوية مختصرة.',
  practical: 'أسلوب عملي تطبيقي: خطوات واضحة وأمثلة يستطيع المصلّون تطبيقها هذا الأسبوع.',
  historical: 'أسلوب سيري تاريخي: يستلهم من سيرة النبي ﷺ أو الصحابة أو تاريخ الأمة ليقرر المعنى.',
};

function buildUserMessage_(form, dateDMY) {
  const style = STYLE_LABELS_[form.styleMode] || STYLE_LABELS_.auto;
  const notes = (form.notes || '').trim();
  return [
    'اكتب خطبة جمعة كاملة وفق القواعد.',
    '',
    'عنوان الخطبة: ' + form.topic,
    'تاريخ الخطبة: ' + dateDMY,
    'توجيه الأسلوب: ' + style,
    notes ? 'توجيهات إضافية من الخطيب: ' + notes : 'لا توجد توجيهات إضافية.',
    '',
    'أخرج نص الخطبة فقط.',
  ].join('\n');
}

function callGemini_(cfg, userText) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + cfg.model + ':generateContent';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': cfg.key },
    payload: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      // نماذج Gemini الحديثة تحسب التفكير من حد الإخراج نفسه، فالحد هنا مرتفع
      generationConfig: { maxOutputTokens: 32000, temperature: 0.9 },
    }),
    muteHttpExceptions: true,
  });
  const data = JSON.parse(res.getContentText());
  if (res.getResponseCode() !== 200) {
    throw new Error('خطأ من Gemini: ' + ((data.error && data.error.message) || res.getResponseCode()));
  }
  const cand = (data.candidates || [])[0] || {};
  const parts = (cand.content && cand.content.parts) || [];
  const text = parts.map(function (p) { return p.text || ''; }).join('').trim();
  if (!text) throw new Error('لم يرجع النموذج نصاً (سبب التوقف: ' + (cand.finishReason || 'غير معروف') + ').');
  return text;
}

// ينسخ القالب من درايف إن وُجد، ثم يكتب الخطبة فيه، ويضعه في المجلد المحدد.
function saveAsDoc_(cfg, topic, dateDMY, text) {
  const title = topic + ' - ' + dateDMY;
  let doc;
  let file;
  if (cfg.templateId) {
    file = DriveApp.getFileById(cfg.templateId).makeCopy(title);
    doc = DocumentApp.openById(file.getId());
  } else {
    doc = DocumentApp.create(title);
    file = DriveApp.getFileById(doc.getId());
  }
  const body = doc.getBody();
  body.clear();
  text.split('\n').forEach(function (line) {
    if (!line.trim()) return;
    const p = body.appendParagraph(line);
    p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  });
  doc.saveAndClose();
  if (cfg.folderId) {
    DriveApp.getFolderById(cfg.folderId).addFile(file);
    DriveApp.getRootFolder().removeFile(file);
  }
  return doc.getUrl();
}
