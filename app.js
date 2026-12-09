import {
  MAX_ATTEMPTS, MIN_CHARS, MAX_CHARS, STRUCTURES,
  stripMarkup, checkKhutba, countChars, withCountLine,
  buildSystemPrompt, buildFirstUserMessage, buildRetryMessage, buildAdjustMessage,
  formatDateDMY, nextFridayISO, pickStyleSamples, pickTitleSamples,
  PROFILE_FIELDS, profileToText, withHeader,
} from './lib/khutba.js';
import { topicHints, HINT_KINDS } from './lib/hints.js';
import { TOPIC_GROUPS, syncSuggestions, replaceSuggestion, mergeGroups, availableFor, parseTopicList, isUsedTopic, sameTopicItems } from './lib/topics.js';
import { DEFAULT_RULES, effectiveRules } from './lib/rules.js';
import { DEFAULT_SENSITIVE_TEXT, parseSensitive, scanSensitive } from './lib/sensitive.js';
import {
  SUMMARY_MAX_ATTEMPTS, buildSummarySystemPrompt, buildSummaryUserMessage, buildSummaryRetry,
  cleanSummary, evaluateSummary,
} from './lib/summary.js';
import { GOOGLE_SCOPES, createKhutbaDoc, describeSave } from './lib/gdocs.js';
import { plainText, toHtml, COLORS } from './lib/format.js';

import { PROVIDERS, DEFAULT_PROVIDER, buildProviderRequest, parseProviderResponse, providerErrorMessage } from './lib/providers.js';
// معرّف قالب «الترغيب في الزواج وتيسيره» المنسوخ في درايف (ليس سراً)
const DEFAULT_TEMPLATE_ID = '1GGDqunc9KQjRyRBv48tpIrCb7ov8vGA5poLpltuWntY';
// مجلد «خطب» في درايف: تُحفظ فيه كل خطبة تُنشأ في Google Docs (معرّف المجلد ليس سراً)
const DEFAULT_FOLDER_ID = '1kyZbG1F7bt3xdCfGw3KElmyQE3JnQ_Cu';
function folderId() {
  // || وليس ??: القيمة المحفوظة الفارغة يجب ألا تحوّل الحفظ إلى جذر My Drive
  return localStorage.getItem(K.gFolderId) || DEFAULT_FOLDER_ID;
}
const K = {
  profile: 'khutba.profile',
  rules: 'khutba.rules',
  sensitive: 'khutba.sensitive',
  city: 'khutba.city',
  gClientId: 'khutba.gClientId',
  gTemplateId: 'khutba.gTemplateId',
  gFolderId: 'khutba.gFolderId',
  key: 'khutba.apiKey',
  dsKey: 'khutba.dsKey',
  dsModel: 'khutba.dsModel',
  provider: 'khutba.provider',
  model: 'khutba.model',
  theme: 'khutba.theme',
  archive: 'khutba.archive',
  generatedTopics: 'khutba.generatedTopics',
  hiddenTopics: 'khutba.hiddenTopics',
  extraTopics: 'khutba.extraTopics',
  page: 'khutba.page',
  refs: 'khutba.refs',
  legacy: 'khutba.history', // النسخة الأولى من التطبيق
  draft: 'khutba.draft', // مسودة الحفظ التلقائي لخطبة لم تُحفظ في الأرشيف بعد
};

const CHECKS = [
  ['length', `الطول بين ${MIN_CHARS} و${MAX_CHARS} حرفاً`],
  ['date', 'التاريخ في الترويسة بصيغة DD-MM-YYYY'],
  ['author', 'سطر «إعداد وإلقاء : الإمام هشام اجحيلل»'],
  ['first', 'عنوان «الخطبة الأولى»'],
  ['second', 'عنوان «الخطبة الثانية»'],
  ['intro', 'مقدمة مسجوعة بحمد الله وبراعة استهلال قبل «أمَّا بعدُ»'],
  ['istighfar', 'ختام الخطبة الأولى بالاستغفار'],
  ['finalVerse', 'الآية الختامية'],
];

const $ = (id) => document.getElementById(id);
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ---------- التخزين ----------
function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    toast('تعذّر الحفظ: مساحة التخزين في المتصفح ممتلئة. احذف بعض العناصر أو صدّر نسخة احتياطية.', true);
    return false;
  }
}

let archive = read(K.archive, []);
let refs = read(K.refs, []);
// خطب الإمام المرفقة مع التطبيق (data/khutbas.json)، تُحمَّل مرة واحدة عند البدء
let builtInLibrary = [];
let current = null; // { archiveId, title, dateDMY, model } — النص نفسه يُقرأ من المحرر
let structureCounter = Math.floor(Math.random() * STRUCTURES.length);

// ---------- واجهة مساعدة ----------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

let toastTimer = null;
function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.style.background = isError ? '#8c1d18' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}

// رابط الخطبة المنشأة مع الحساب والمجلد، ليظهر أين حُفظت بالضبط
function showSavedDoc(url, info) {
  const s = $('status');
  s.hidden = false;
  s.classList.remove('error');
  s.replaceChildren(
    el('div', {}, 'تم إنشاء الخطبة في Google Docs.'),
    el('div', { class: 'small' }, `الحساب: ${info.account || 'غير معروف'} — المجلد: ${info.folder}`),
    el('a', { href: url, target: '_blank', rel: 'noopener' }, 'فتح الخطبة في Google Docs'),
  );
  console.info('khutba saved', { url, ...info });
}

function status(msg, isError = false) {
  const s = $('status');
  s.textContent = msg;
  s.hidden = !msg;
  s.classList.toggle('error', isError);
}

function confirmAction(text) {
  $('confirmText').textContent = text;
  const d = $('confirmDialog');
  return new Promise((resolve) => {
    d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
    d.showModal();
  });
}

// الصفحات الفرعية (ملف الخطيب، الإعدادات) تظهر تحت تبويب «المزيد» في القائمة.
const NAV_OF = { profile: 'more', settings: 'more' };
function switchTab(name) {
  const nav = NAV_OF[name] || name;
  document.querySelectorAll('.tab').forEach((b) => {
    const on = b.dataset.tab === nav;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
  window.scrollTo({ top: 0 });
}

function updateCounts() {
  $('refCount').textContent = refs.length;
  $('archCount').textContent = archive.length;
}

function applyTheme(value) {
  if (value === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', value);
}

// ---------- الإعدادات ----------
function getProvider() {
  const p = localStorage.getItem(K.provider);
  return PROVIDERS[p] ? p : DEFAULT_PROVIDER;
}

// مفتاح كل مزوّد يُحفظ منفصلاً
function keyKey(provider = getProvider()) {
  return provider === 'deepseek' ? K.dsKey : K.key;
}

function modelKey(provider = getProvider()) {
  return provider === 'deepseek' ? K.dsModel : K.model;
}

function getKey() {
  return localStorage.getItem(keyKey()) || '';
}

function defaultModel(provider = getProvider()) {
  return PROVIDERS[provider].models[0].id;
}

function fillModels() {
  const provider = getProvider();
  const sel = $('model');
  sel.replaceChildren(...PROVIDERS[provider].models.map((m) => el('option', { value: m.id }, m.label)));
  const saved = localStorage.getItem(modelKey(provider));
  sel.value = PROVIDERS[provider].models.some((m) => m.id === saved) ? saved : defaultModel(provider);
}

function initSettings() {
  $('provider').replaceChildren(...Object.entries(PROVIDERS).map(([id, p]) => el('option', { value: id }, p.label)));
  $('provider').value = getProvider();
  fillModels();
  $('model').addEventListener('change', () => localStorage.setItem(modelKey(), $('model').value));
  $('provider').addEventListener('change', () => {
    localStorage.setItem(K.provider, $('provider').value);
    fillModels();
    $('apiKey').value = getKey();
    $('apiKey').placeholder = PROVIDERS[getProvider()].keyPlaceholder;
  });

  $('apiKey').value = getKey();
  $('apiKey').placeholder = PROVIDERS[getProvider()].keyPlaceholder;
  $('saveKeyBtn').addEventListener('click', () => {
    const v = $('apiKey').value.trim();
    if (!v) return toast('أدخل المفتاح أولاً.', true);
    localStorage.setItem(keyKey(), v);
    toast('تم حفظ المفتاح في هذا المتصفح.');
  });
  $('clearKeyBtn').addEventListener('click', async () => {
    if (!(await confirmAction('مسح مفتاح API لهذا المزوّد من هذا المتصفح؟'))) return;
    localStorage.removeItem(keyKey());
    $('apiKey').value = '';
    toast('تم مسح المفتاح.');
  });

  const theme = localStorage.getItem(K.theme) || 'auto';
  $('theme').value = theme;
  applyTheme(theme);
  $('theme').addEventListener('change', () => {
    localStorage.setItem(K.theme, $('theme').value);
    applyTheme($('theme').value);
  });

  $('exportBackupBtn').addEventListener('click', exportBackup);
  $('importBackup').addEventListener('change', importBackup);
}

// ---------- الاتصال بـ Claude ----------
// يرسل الطلب إلى المزوّد المختار في الإعدادات (Claude أو DeepSeek)
async function callClaude({ key, model, system, messages }) {
  const provider = getProvider();
  const { url, init } = buildProviderRequest(provider, { key, model, system, messages });
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
    throw new Error(providerErrorMessage(provider, res.status, detail));
  }
  const { text, stopReason, types } = parseProviderResponse(provider, await res.json());
  if (!text.trim() && (stopReason === 'length' || stopReason === 'max_tokens')) {
    throw new Error('توقّف النموذج لبلوغ حد الطول قبل أن يكتب النص. أعد المحاولة، أو جرّب نموذجاً آخر من الإعدادات.');
  }
  if (!text.trim()) {
    throw new Error(`لم يرجع النموذج أي نص (سبب التوقف: ${stopReason ?? 'غير معروف'}، أنواع المحتوى: ${types || 'لا شيء'}). جرّب نموذجًا آخر من الإعدادات.`);
  }
  return text;
}

// يطلب الخطبة حتى MAX_ATTEMPTS مرات، ويعيد أفضل محاولة.
async function requestKhutba({ key, model, system, messages, onAttempt }) {
  let best = null;
  let msgs = messages;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onAttempt?.(attempt);
    const raw = await callClaude({ key, model, system, messages: msgs });
    const text = stripMarkup(raw);
    if (!text) throw new Error('لم يرجع النموذج أي نص. جرّب مرة أخرى، أو غيّر النموذج من الإعدادات.');
    const check = checkKhutba(text);
    if (!best || check.problems.length < best.check.problems.length) best = { text, check };
    if (check.ok) break;
    msgs = [...msgs, { role: 'assistant', content: raw }, { role: 'user', content: buildRetryMessage(check) }];
  }
  return best;
}

function setBusy(on) {
  $('generateBtn').disabled = on;
  $('generateBtn').textContent = on ? 'جاري التوليد…' : 'توليد الخطبة';
  $('adjustBtn').disabled = on || !$('editor').value.trim();
}

// ---------- التوليد ----------
async function onGenerate(e) {
  e.preventDefault();
  const key = getKey();
  if (!key) {
    status('أضف مفتاح Claude API من الإعدادات أولاً.', true);
    switchTab('settings');
    return;
  }
  const topic = $('topic').value.trim();
  const dateISO = $('date').value;
  if (!topic || !dateISO) {
    status('أدخل عنوان الخطبة والتاريخ.', true);
    return;
  }

  const model = $('model').value;
  const dateDMY = formatDateDMY(dateISO);
  const user = buildFirstUserMessage({
    topic,
    dateDMY,
    notes: $('notes').value,
    structureIndex: structureCounter++,
    styleMode: $('styleMode').value,
    samples: pickStyleSamples([...builtInLibrary, ...refs]),
    titleSamples: pickTitleSamples(sameTopicItems(topic, [...builtInLibrary, ...refs, ...archive])),
    profile: profileToText(loadProfile()),
  });

  setBusy(true);
  try {
    const best = await requestKhutba({
      key, model, system: buildSystemPrompt(currentRules()),
      messages: [{ role: 'user', content: user }],
      onAttempt: (a) => status(`جاري التوليد… المحاولة ${a} من ${MAX_ATTEMPTS}`),
    });
    current = { archiveId: null, title: topic, dateDMY, model };
  rememberGeneratedTopic(topic);
    // الترويسة تُبنى من عنوان الخطبة الفعلي وتاريخها، لا من صياغة النموذج
    $('editor').value = withHeader(best.text, { title: topic, dateDMY });
    refresh();
    saveToArchive({ quiet: true });
    const doneMsg = best.check.ok
      ? 'تم التوليد وفق الشروط، وحُفظت الخطبة في الأرشيف.'
      : 'تم التوليد، لكن بعض الشروط لم تتحقق. راجع تبويب المراجعة.';
    status(doneMsg, !best.check.ok);
    // الخطبة تظهر في صفحة المحرر، والرسالة تُعرض هناك أيضاً
    switchTab('editor');
    toast(doneMsg, !best.check.ok);
    createDocAfterGeneration();
  } catch (err) {
    status(err.message || 'حدث خطأ غير متوقع.', true);
  } finally {
    setBusy(false);
  }
}

async function onAdjust() {
  const key = getKey();
  if (!key) return toast('أضف المفتاح من الإعدادات أولاً.', true);
  const body = plainText($('editor').value).trim();
  if (!body) return;

  const btn = $('adjustBtn');
  btn.disabled = true;
  btn.textContent = 'جاري الضبط…';
  try {
    const model = current?.model || $('model').value;
    const best = await requestKhutba({
      key, model, system: buildSystemPrompt(currentRules()),
      messages: [{ role: 'user', content: buildAdjustMessage(body) }],
      onAttempt: (a) => status(`جاري ضبط الطول… المحاولة ${a} من ${MAX_ATTEMPTS}`),
    });
    $('editor').value = current?.title && current?.dateDMY
      ? withHeader(best.text, { title: current.title, dateDMY: current.dateDMY })
      : best.text;
    refresh();
    status(best.check.ok ? 'تم ضبط الطول، والنص وفق الشروط.' : 'تم الضبط، لكن بعض الشروط تحتاج مراجعة يدوية.', !best.check.ok);
  } catch (err) {
    status(err.message, true);
  } finally {
    btn.textContent = 'ضبط الطول بالذكاء الاصطناعي';
    refresh();
  }
}

// ---------- المحرر والفحص ----------
// المعاينة: النص بتنسيقه واتجاه الصفحة وعدد الأعمدة، تُحدَّث عند فتح تبويبها وعند التغيير
function renderPreview() {
  const box = $('fmtPreview');
  if (!box) return;
  const raw = $('editor').value.trim();
  const page = currentPage();
  box.className = `fmt-preview ${page.orientation} cols-${page.columns}`;
  box.innerHTML = raw ? toHtml(raw, page) : '<p class="muted">لا توجد خطبة بعد. ولّد خطبة أو اكتب نصها في تبويب الكتابة.</p>';
}

// تبويبات المحرر: الكتابة والمعاينة والمراجعة
function initEditorTabs() {
  document.querySelectorAll('.ed-tab').forEach((btn) => btn.addEventListener('click', () => {
    const name = btn.dataset.etab;
    document.querySelectorAll('.ed-tab').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.ed-pane').forEach((p) => { p.hidden = p.dataset.epane !== name; });
    if (name === 'preview') renderPreview();
  }));
}

// ---------- الحفظ التلقائي ----------
// الخطبة المحفوظة في الأرشيف تُحدَّث في مكانها، وغير المحفوظة تُحفظ مسودةً منفصلة.
// لا يُنشأ أي عنصر جديد في الأرشيف تلقائياً.
let autosaveTimer = null;
let autosavePending = false;

function setAutosaveState(text) {
  const el = $('autosaveState');
  if (el) el.textContent = text;
}

function scheduleAutosave() {
  autosavePending = true;
  setAutosaveState('جارٍ الحفظ…');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runAutosave, 1200);
}

function runAutosave() {
  clearTimeout(autosaveTimer);
  if (!autosavePending) return;
  autosavePending = false;
  const body = $('editor').value;
  if (!body.trim()) {
    localStorage.removeItem(K.draft);
    setAutosaveState('');
    return;
  }
  if (current?.archiveId) {
    saveToArchive({ quiet: true });
  } else {
    persist(K.draft, { body, topic: $('topic').value, date: $('date').value, savedAt: Date.now() });
  }
  setAutosaveState('تم الحفظ تلقائياً');
}

// عند فتح التطبيق: إن كانت هناك مسودة والمحرر فارغ، تُستعاد.
function restoreDraft() {
  if ($('editor').value.trim() || current) return;
  const d = read(K.draft, null);
  if (!d || typeof d.body !== 'string' || !d.body.trim()) return;
  $('editor').value = d.body;
  if (d.topic) $('topic').value = d.topic;
  if (d.date) $('date').value = d.date;
  refresh();
  setAutosaveState('تم الاسترجاع من المسودة');
  toast('استُرجعت مسودة لم تُحفظ في الأرشيف.');
}

function refresh() {
  const raw = $('editor').value.trim();
  if (!$('fmtPreview').closest('.ed-pane').hidden) renderPreview();
  const body = plainText(raw);
  const len = countChars(body);
  const countEl = $('outCount');
  countEl.textContent = `${len} حرف`;
  countEl.classList.toggle('off', !!body && (len < MIN_CHARS || len > MAX_CHARS));

  const hasText = body.length > 0;
  for (const id of ['saveBtn', 'copyBtn', 'txtBtn', 'docBtn', 'printBtn', 'gdocBtn', 'summaryBtn']) $(id).disabled = !hasText;
  $('adjustBtn').disabled = !hasText;

  if (!hasText) {
    $('checks').replaceChildren();
    $('outWarn').hidden = true;
    $('sensitiveBox').hidden = true;
    $('summaryBox').hidden = true;
    return;
  }

  const check = checkKhutba(body);
  const failed = new Set(check.problems.map((p) => p.key));
  $('checks').replaceChildren(...CHECKS.map(([key, label]) => {
    const ok = !failed.has(key);
    return el('li', { class: ok ? 'pass' : 'fail' }, `${ok ? '✓' : '✗'} ${label}`);
  }));
  $('outWarn').hidden = check.ok;
  $('outWarn').textContent = `${check.problems.length} شرط لم يتحقق بعد. تفاصيله في القائمة أعلاه.`;
  renderSensitive(body);
}

// ---------- ملخص الخطبة ----------
let summaryText = '';
let summaryTitle = '';

// يطلب ملخصاً بين 40% و50% من طول الخطبة، ويعيد المحاولة إن خرج عن المدى.
async function onSummary() {
  const key = getKey();
  if (!key) return toast('أضف المفتاح من الإعدادات أولاً.', true);
  const body = plainText($('editor').value).trim();
  if (!body) return;

  const btn = $('summaryBtn');
  btn.disabled = true;
  btn.textContent = 'جاري التلخيص…';
  try {
    const model = current?.model || $('model').value;
    const sourceChars = countChars(body);
    let msgs = [{ role: 'user', content: buildSummaryUserMessage(body, sourceChars) }];
    let best = null;
    for (let attempt = 1; attempt <= SUMMARY_MAX_ATTEMPTS; attempt++) {
      status(`جاري التلخيص… المحاولة ${attempt} من ${SUMMARY_MAX_ATTEMPTS}`);
      const raw = await callClaude({ key, model, system: buildSummarySystemPrompt(), messages: msgs });
      const text = cleanSummary(raw);
      if (!text) throw new Error('لم يرجع النموذج نص الملخص. جرّب مرة أخرى.');
      const ev = evaluateSummary(text, sourceChars);
      if (!best || ev.distance < best.ev.distance) best = { text, ev };
      if (ev.ok) break;
      msgs = [...msgs, { role: 'assistant', content: raw }, { role: 'user', content: buildSummaryRetry(ev.chars, ev.min, ev.max) }];
    }
    showSummary(best.text, best.ev, sourceChars);
    if (current?.archiveId) {
      const item = archive.find((a) => a.id === current.archiveId);
      if (item) {
        item.summary = best.text;
        persist(K.archive, archive);
        renderArchive();
        renderRecent();
      }
    }
    status(best.ev.ok
      ? 'تم إنشاء الملخص ضمن المدى المطلوب، وحُفظ مع الخطبة في الأرشيف.'
      : 'تم الملخص، لكن طوله خارج المدى المطلوب. راجعه قبل الاستعمال.', !best.ev.ok);
  } catch (err) {
    status(err.message || 'تعذّر إنشاء الملخص.', true);
  } finally {
    btn.textContent = 'ملخص الخطبة';
    refresh();
  }
}

function showSummary(text, ev, sourceChars) {
  summaryText = text;
  summaryTitle = `ملخص - ${fileBase()}`;
  $('summaryText').value = text;
  $('summaryMeta').textContent = `الملخص ${ev.chars} حرف من أصل ${sourceChars} حرفاً. المدى المطلوب: من ${ev.min} إلى ${ev.max}.`;
  $('summaryBox').hidden = false;
  $('summaryBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function onSummaryGoogleDoc() {
  if (!summaryText) return;
  const templateId = localStorage.getItem(K.gTemplateId) || DEFAULT_TEMPLATE_ID;
  const btn = $('summaryGdocBtn');
  btn.disabled = true;
  btn.textContent = 'جاري الإنشاء…';
  try {
    const token = await getGoogleToken();
    status('جاري إنشاء الملخص في Google Docs…');
    const { url } = await createKhutbaDoc({ token, templateId, title: summaryTitle, text: summaryText, folderId: folderId() });
    status('تم إنشاء الملخص في حسابك على Google Docs.');
    window.open(url, '_blank', 'noopener');
  } catch (err) {
    status(err.message || 'تعذّر إنشاء المستند.', true);
  } finally {
    btn.textContent = 'إنشاء الملخص في Google Docs';
    btn.disabled = false;
  }
}

function initSummary() {
  $('summaryBtn').addEventListener('click', onSummary);
  $('summaryCopyBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      toast('تم نسخ الملخص.');
    } catch {
      toast('تعذّر النسخ من هذا المتصفح.', true);
    }
  });
  $('summaryTxtBtn').addEventListener('click', () => {
    downloadBlob(new Blob([summaryText], { type: 'text/plain;charset=utf-8' }), `${summaryTitle}.txt`);
  });
  $('summaryGdocBtn').addEventListener('click', onSummaryGoogleDoc);
}

// ---------- الكلمات الحساسة ----------
function currentSensitive() {
  return parseSensitive(localStorage.getItem(K.sensitive) || DEFAULT_SENSITIVE_TEXT);
}

function renderSensitive(body) {
  const hits = scanSensitive(body, currentSensitive());
  const box = $('sensitiveBox');
  box.hidden = hits.length === 0;
  $('sensitiveList').replaceChildren(...hits.map((h) => el('li', {},
    el('strong', {}, `«${h.term}» ×${h.count}`),
    el('span', { class: 'muted' }, ` — ${h.reason}`),
    ...h.snippets.map((s) => el('div', { class: 'snippet' }, s)))));
}

function initSensitive() {
  $('sensitiveText').value = localStorage.getItem(K.sensitive) || DEFAULT_SENSITIVE_TEXT;
  $('sensitiveSaveBtn').addEventListener('click', () => {
    const text = $('sensitiveText').value.trim();
    if (!parseSensitive(text).length) return toast('أضف كلمة واحدة على الأقل.', true);
    if (!persist(K.sensitive, text)) return;
    refresh();
    toast('تم حفظ القائمة.');
  });
  $('sensitiveResetBtn').addEventListener('click', async () => {
    if (!(await confirmAction('استعادة القائمة الافتراضية؟ ستفقد تعديلاتك.'))) return;
    localStorage.removeItem(K.sensitive);
    $('sensitiveText').value = DEFAULT_SENSITIVE_TEXT;
    refresh();
    toast('تمت استعادة القائمة الافتراضية.');
  });
}

function outputTitle() {
  return current?.title || $('topic').value.trim() || 'خطبة';
}

// النص الظاهر بلا علامات التنسيق، مع سطر العدد: للنسخ والتحميل والطباعة
function finalText() {
  return withCountLine(plainText($('editor').value).trim());
}

// النص بعلامات التنسيق كما كتبها المستخدم: لإنشاء مستند Google Docs المنسّق
function finalRichText() {
  return withCountLine($('editor').value.trim());
}

// ---------- التنسيق: شريط الأدوات، إعدادات الصفحة، المعاينة ----------
// "كما في القالب" تعني ترك اتجاه الصفحة وعدد الأعمدة كما هما في ملف القالب
function currentPage() {
  const o = $('pageOrientation').value;
  const c = $('pageColumns').value;
  return {
    orientation: o === 'landscape' || o === 'portrait' ? o : undefined,
    columns: c === '2' ? 2 : c === '1' ? 1 : undefined,
    align: 'right',
  };
}

function savePageSettings() {
  persist(K.page, currentPage());
}

function initFormat() {
  initEditorTabs();
  const saved = read(K.page, {}) || {};
  $('pageOrientation').value = ['portrait', 'landscape'].includes(saved.orientation) ? saved.orientation : 'template';
  $('pageColumns').value = Number(saved.columns) === 2 ? '2' : Number(saved.columns) === 1 ? '1' : 'template';
  for (const id of ['pageOrientation', 'pageColumns']) {
    $(id).addEventListener('change', () => { savePageSettings(); renderPreview(); });
  }
  $('fmtAlign').addEventListener('change', () => applyFormat('align'));
  $('fmtColor').addEventListener('change', () => applyFormat('color'));
  document.querySelectorAll('.fmt-bar [data-cmd]').forEach((b) =>
    b.addEventListener('click', () => applyFormat(b.dataset.cmd)));
}

// يلفّ المحدد بعلامة، أو يُدرج العلامة ويضع المؤشر بينها إن لم يكن هناك تحديد
function wrapSelection(open, close) {
  const ta = $('editor');
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  const sel = ta.value.slice(s, e);
  ta.setRangeText(`${open}${sel}${close}`, s, e, 'end');
  if (!sel) ta.setSelectionRange(s + open.length, s + open.length);
  ta.dispatchEvent(new Event('input'));
  ta.focus();
}

function applyFormat(cmd) {
  const ta = $('editor');
  if (!ta.value.trim()) return ta.focus();
  if (cmd === 'bold') return wrapSelection('[[b]]', '[[/]]');
  if (cmd === 'size-up') return wrapSelection('[[size:22]]', '[[/]]');
  if (cmd === 'size-down') return wrapSelection('[[size:14]]', '[[/]]');
  if (cmd === 'color') {
    return wrapSelection(`[[color:${$('fmtColor').value}]]`, '[[/]]');
  }
  if (cmd === 'align') {
    // المحاذاة تخص الفقرة كاملة: نوسّع المحدد إلى بداية أول سطر ونهاية آخر سطر
    const { value } = ta;
    const s = value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let e = value.indexOf('\n', ta.selectionEnd);
    if (e === -1) e = value.length;
    ta.setRangeText(`[[align:${$('fmtAlign').value}]]${value.slice(s, e)}[[/]]`, s, e, 'end');
    ta.dispatchEvent(new Event('input'));
    return ta.focus();
  }
  if (cmd === 'clear') {
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const cleaned = ta.value.slice(s, e).replace(/\[\[(\/|b|size:\d+|color:[a-z]+|align:[a-z]+)\]\]/g, '');
    ta.setRangeText(cleaned, s, e, 'select');
    ta.dispatchEvent(new Event('input'));
    return ta.focus();
  }
}

function fileBase() {
  const dateDMY = current?.dateDMY || formatDateDMY($('date').value);
  const safe = outputTitle().replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'khutba';
  return `${safe} - ${dateDMY}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- Google Docs ----------
let gToken = null;
let gExpiresAt = 0;

// يطلب رمز وصول من Google. يجب استدعاؤها مباشرة من نقرة المستخدم.
function signInGoogle() {
  const clientId = localStorage.getItem(K.gClientId);
  if (!clientId) return Promise.reject(new Error('أضف معرّف OAuth من الإعدادات أولاً.'));
  if (!window.google?.accounts?.oauth2) return Promise.reject(new Error('تعذّر تحميل خدمة Google. تحقق من الاتصال.'));
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      callback: (r) => {
        if (r.error) return reject(new Error(`تعذّر الدخول إلى Google: ${r.error}`));
        gToken = r.access_token;
        gExpiresAt = Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60000;
        resolve(gToken);
      },
      error_callback: (e) => reject(new Error(`تعذّر الدخول إلى Google: ${e?.type || 'خطأ غير معروف'}`)),
    });
    client.requestAccessToken({ prompt: gToken ? '' : 'consent' });
  });
}

function getGoogleToken() {
  if (gToken && Date.now() < gExpiresAt) return Promise.resolve(gToken);
  return signInGoogle();
}

// بعد التوليد تُنشأ الخطبة مباشرة في Google Docs، لكن فقط إن كان تسجيل الدخول فعّالاً.
// لا نفتح نافذة تسجيل الدخول تلقائياً لأن المتصفح يمنعها خارج نقرة المستخدم.
function createDocAfterGeneration() {
  if (!localStorage.getItem(K.gClientId)) return;
  if (!(gToken && Date.now() < gExpiresAt)) {
    status('الخطبة جاهزة في التطبيق. اضغط "إنشاء في Google Docs" لإرسالها إلى درايف، وسجّل الدخول أولاً إن طُلب منك.');
    return;
  }
  onCreateGoogleDoc();
}

// خلفية الترويسة المعتمدة (assets/header-banner.png)؛ إن تعذّر تحميلها يبقى صورة القالب
async function loadHeaderImage() {
  try {
    const res = await fetch('./assets/header-banner.png');
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
  } catch {
    return undefined;
  }
}

async function onCreateGoogleDoc() {
  const body = finalRichText();
  if (!body) return;
  const templateId = localStorage.getItem(K.gTemplateId) || DEFAULT_TEMPLATE_ID;
  const btn = $('gdocBtn');
  btn.disabled = true;
  btn.textContent = 'جاري الإنشاء…';
  try {
    const token = await getGoogleToken();
    status('جاري إنشاء المستند في Google Docs…');
    const headerImage = await loadHeaderImage();
    const { url } = await createKhutbaDoc({ token, templateId, title: fileBase(), text: body, page: currentPage(), folderId: folderId(), headerImage });
    const info = await describeSave(token, folderId());
    showSavedDoc(url, info);
    window.open(url, '_blank', 'noopener');
  } catch (err) {
    status(err.message || 'تعذّر إنشاء المستند.', true);
  } finally {
    btn.textContent = 'إنشاء في Google Docs';
    refresh();
  }
}

function initGoogleSettings() {
  $('gClientId').value = localStorage.getItem(K.gClientId) || '';
  $('gTemplateId').value = localStorage.getItem(K.gTemplateId) || DEFAULT_TEMPLATE_ID;
  $('gFolderId').value = localStorage.getItem(K.gFolderId) || DEFAULT_FOLDER_ID;
  $('gSaveBtn').addEventListener('click', () => {
    localStorage.setItem(K.gClientId, $('gClientId').value.trim());
    localStorage.setItem(K.gTemplateId, $('gTemplateId').value.trim() || DEFAULT_TEMPLATE_ID);
    localStorage.setItem(K.gFolderId, $('gFolderId').value.trim() || DEFAULT_FOLDER_ID);
    toast('تم حفظ إعداد Google.');
  });
  $('gSignInBtn').addEventListener('click', () => {
    getGoogleToken()
      .then(() => toast('تم تسجيل الدخول بـ Google.'))
      .catch((err) => toast(err.message, true));
  });
  $('gdocBtn').addEventListener('click', onCreateGoogleDoc);
}

// ---------- الأرشيف ----------
function saveToArchive({ quiet = false } = {}) {
  const body = $('editor').value.trim();
  if (!body) return;
  const meta = current || {};
  const item = {
    id: meta.archiveId || newId(),
    title: meta.title || $('topic').value.trim() || body.split('\n')[0].slice(0, 60),
    dateDMY: meta.dateDMY || formatDateDMY($('date').value),
    model: meta.model || $('model').value,
    body,
    savedAt: Date.now(),
  };
  const idx = archive.findIndex((a) => a.id === item.id);
  if (idx >= 0) {
    item.summary = archive[idx].summary; // نحافظ على ملخص الخطبة عند تعديل نصها
    archive[idx] = item;
  } else {
    archive.unshift(item);
  }
  if (!persist(K.archive, archive)) return;

  current = { archiveId: item.id, title: item.title, dateDMY: item.dateDMY, model: item.model };
  localStorage.removeItem(K.draft); // صارت الخطبة في الأرشيف، فلا حاجة للمسودة
  renderArchive();
  renderRecent();
  updateCounts();
  renderTopicIdeas();
  if (!quiet) toast('تم الحفظ في الأرشيف.');
}

function renderArchive() {
  const q = $('archiveSearch').value.trim().toLowerCase();
  const list = archive.filter((a) => !q || a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q));
  const container = $('archiveList');
  if (!list.length) {
    container.replaceChildren(el('p', { class: 'muted' }, archive.length ? 'لا توجد نتائج مطابقة.' : 'الأرشيف فارغ. الخطب المولّدة تُحفظ هنا تلقائياً.'));
    return;
  }
  // كل موضوع في مجموعة مطوية، وكل خطبة داخلها عنصر مستقل
  const groups = new Map();
  for (const a of list) {
    if (!groups.has(a.title)) groups.set(a.title, []);
    groups.get(a.title).push(a);
  }
  container.replaceChildren(...[...groups].map(([title, items]) => el('details', { class: 'arch-group' },
    el('summary', {},
      el('span', { class: 'item-title' }, title),
      el('span', { class: 'count' }, `${items.length} ${items.length === 1 ? 'خطبة' : 'خطب'}`)),
    ...items.map(archiveItemNode))));
}

function archiveItemNode(a) {
  const ok = checkKhutba(a.body).ok;
  const len = countChars(a.body);
  return el('div', { class: 'item' },
    el('div', { class: 'item-head' },
      el('div', {},
        el('span', { class: `badge ${ok ? 'ok' : 'bad'}` }, ok ? 'وفق الشروط' : 'يحتاج مراجعة'),
      ),
      el('span', { class: 'item-meta' }, `${a.dateDMY} · ${len} حرف`),
    ),
    ...(a.summary ? [el('details', { class: 'arch-summary' },
      el('summary', {}, 'عرض الملخص'),
      el('p', {}, a.summary))] : []),
    el('p', {}, a.body.slice(0, 180) + '…'),
    el('div', { class: 'actions' },
      el('button', { class: 'small', type: 'button', onclick: () => openArchived(a.id) }, 'فتح في المحرر'),
      el('button', { class: 'small danger', type: 'button', onclick: () => deleteArchived(a.id) }, 'حذف'),
    ),
  );
}

// آخر ثلاث خطب في الأرشيف: للمتابعة من حيث توقفت
function renderRecent() {
  const box = $('recentBox');
  if (!box) return;
  const items = archive.slice(0, 3);
  box.hidden = items.length === 0;
  if (!items.length) return;
  $('recentList').replaceChildren(...items.map((a) => el('div', { class: 'recent-item' },
    el('div', { class: 'recent-text' },
      el('strong', {}, a.title || 'بدون عنوان'),
      el('span', { class: 'item-meta' }, `${a.dateDMY || ''} · ${countChars(a.body)} حرف`)),
    el('button', { type: 'button', class: 'secondary-btn', onclick: () => { openArchived(a.id); switchTab('editor'); } }, 'متابعة'))));
  $('recentAllBtn').onclick = () => switchTab('archive');
}

function openArchived(id) {
  const item = archive.find((a) => a.id === id);
  if (!item) return;
  current = { archiveId: item.id, title: item.title, dateDMY: item.dateDMY, model: item.model };
  $('editor').value = item.body;
  $('topic').value = item.title;
  refresh();
  switchTab('editor');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deleteArchived(id) {
  const item = archive.find((a) => a.id === id);
  if (!item) return;
  if (!(await confirmAction(`حذف «${item.title}» من الأرشيف نهائياً؟`))) return;
  archive = archive.filter((a) => a.id !== id);
  if (current?.archiveId === id) current.archiveId = null;
  persist(K.archive, archive);
  renderArchive();
  renderRecent();
  updateCounts();
}

// ---------- مكتبة الأسلوب ----------
async function onBulkFiles(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length) return;
  const era = $('bulkEra').checked ? 'sep2025' : 'older';
  let added = 0;
  for (const file of files) {
    try {
      let text;
      if (/\.docx$/i.test(file.name)) {
        if (!window.mammoth) throw new Error('قارئ Word غير محمّل');
        const res = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        text = res.value || '';
      } else {
        text = await file.text();
      }
      text = text.trim();
      if (text.length < 100) continue;
      refs.unshift({ id: newId(), title: file.name.replace(/\.(docx|txt|md)$/i, ''), era, body: text, addedAt: Date.now() });
      added++;
    } catch {
      toast(`تعذّر قراءة الملف: ${file.name}`, true);
    }
  }
  if (added && persist(K.refs, refs)) {
    renderRefs();
    updateCounts();
    toast(`أُضيفت ${added} خطبة إلى مكتبة الأسلوب.`);
  }
}

function addManualRef() {
  const body = $('manualText').value.trim();
  if (body.length < 100) return toast('الصق نص خطبة صالحاً (100 حرف على الأقل).', true);
  refs.unshift({
    id: newId(),
    title: $('manualTitle').value.trim() || 'خطبة مرجعية',
    era: $('manualEra').value,
    body,
    addedAt: Date.now(),
  });
  if (!persist(K.refs, refs)) return;
  $('manualTitle').value = '';
  $('manualText').value = '';
  renderRefs();
  updateCounts();
  toast('أُضيفت الخطبة المرجعية.');
}

function renderRefs() {
  const container = $('refList');
  if (!refs.length) {
    container.replaceChildren(el('p', { class: 'muted' }, 'لا توجد خطب مرجعية بعد. ارفع خطبك لتتعلم المولّدات النبرة والتراكيب.'));
    return;
  }
  container.replaceChildren(...refs.map((r) => el('div', { class: 'item' },
    el('div', { class: 'item-head' },
      el('div', {},
        el('span', { class: 'item-title' }, r.title),
        el('span', { class: `badge ${r.era === 'sep2025' ? 'ok' : 'old'}` }, r.era === 'sep2025' ? 'سبتمبر 2025 فما بعد' : 'أرشيف سابق'),
      ),
      el('span', { class: 'item-meta' }, `${countChars(r.body)} حرف`),
    ),
    el('div', { class: 'actions' },
      el('button', { class: 'small', type: 'button', onclick: () => toggleRefEra(r.id) }, 'تغيير الحقبة'),
      el('button', { class: 'small danger', type: 'button', onclick: () => deleteRef(r.id) }, 'حذف'),
    ),
  )));
}

function toggleRefEra(id) {
  const r = refs.find((x) => x.id === id);
  if (!r) return;
  r.era = r.era === 'sep2025' ? 'older' : 'sep2025';
  persist(K.refs, refs);
  renderRefs();
}

async function deleteRef(id) {
  if (!(await confirmAction('حذف هذه الخطبة المرجعية؟'))) return;
  refs = refs.filter((r) => r.id !== id);
  persist(K.refs, refs);
  renderRefs();
  updateCounts();
}

async function clearRefs() {
  if (!refs.length) return;
  if (!(await confirmAction(`حذف جميع الخطب المرجعية (${refs.length})؟`))) return;
  refs = [];
  persist(K.refs, refs);
  renderRefs();
  updateCounts();
}

// ---------- التصدير ----------
function exportTxt() {
  downloadBlob(new Blob([finalText()], { type: 'text/plain;charset=utf-8' }), `${fileBase()}.txt`);
}

function pageCss(page) {
  return `@page { size: A4 ${page.orientation}; margin: 18mm; }`;
}

function exportDoc() {
  const page = currentPage();
  const body = toHtml(finalRichText(), page);
  const cols = page.columns === 2 ? 'column-count:2;column-gap:18pt;' : '';
  const html = `<html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>${pageCss(page)} body{font-family:'Amiri',serif;font-size:18pt;line-height:1.9}</style></head><body><div style="${cols}">${body}</div></body></html>`;
  downloadBlob(new Blob(['﻿', html], { type: 'application/msword' }), `${fileBase()}.doc`);
}

function printKhutba() {
  const page = currentPage();
  const area = $('printArea');
  area.innerHTML = `<div class="fmt-preview ${page.orientation} cols-${page.columns}">${toHtml(finalRichText(), page)}</div>`;
  let style = document.getElementById('printPageStyle');
  if (!style) {
    style = document.createElement('style');
    style.id = 'printPageStyle';
    document.head.appendChild(style);
  }
  style.textContent = pageCss(page);
  switchTab('editor');
  window.print();
}

async function copyKhutba() {
  try {
    await navigator.clipboard.writeText(finalText());
    toast('تم نسخ الخطبة مع سطر عدد الأحرف.');
  } catch {
    toast('تعذّر النسخ من هذا المتصفح.', true);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// ---------- النسخ الاحتياطي ----------
function exportBackup() {
  const data = {
    app: 'khutba-hishamiya',
    version: 2,
    exportedAt: new Date().toISOString(),
    archive,
    refs,
    prefs: { model: localStorage.getItem(K.model), theme: localStorage.getItem(K.theme) },
  };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    `نسخة-الخطب-الهشامية-${new Date().toISOString().slice(0, 10)}.json`);
}

async function importBackup(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return toast('ملف النسخة الاحتياطية غير صالح.', true);
  }
  if (!Array.isArray(data.archive) || !Array.isArray(data.refs)) {
    return toast('الملف لا يحتوي على أرشيف ومكتبة صالحين.', true);
  }
  if (!(await confirmAction(`استيراد النسخة سيستبدل الأرشيف الحالي (${archive.length}) والمكتبة (${refs.length}). متابعة؟`))) return;
  archive = data.archive;
  refs = data.refs;
  if (persist(K.archive, archive) && persist(K.refs, refs)) {
    if (data.prefs?.model) localStorage.setItem(K.model, data.prefs.model);
    if (data.prefs?.theme) {
      localStorage.setItem(K.theme, data.prefs.theme);
      $('theme').value = data.prefs.theme;
      applyTheme(data.prefs.theme);
    }
    $('provider').value = getProvider();
    fillModels();
    renderArchive();
    renderRecent();
    renderRefs();
    updateCounts();
    toast('تم استيراد النسخة الاحتياطية.');
  }
}

// ---------- الترحيل من النسخة الأولى ----------
function migrateLegacy() {
  const legacy = read(K.legacy, null);
  if (!Array.isArray(legacy) || !legacy.length || archive.length) return;
  archive = legacy
    .filter((x) => typeof (x.text ?? x.body) === 'string')
    .map((x) => ({
      id: x.id ? String(x.id) : newId(),
      title: x.title || 'خطبة',
      dateDMY: x.dateDMY || '',
      model: x.model || '',
      body: x.text ?? x.body,
      savedAt: x.createdAt || Date.now(),
    }));
  if (persist(K.archive, archive)) localStorage.removeItem(K.legacy);
}

// ---------- الصفحة الرئيسية: العدّ التنازلي، المواقيت، الأفكار ----------
const PRAYER_LABELS = [['Fajr', 'الفجر'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];

// أقرب جمعة قادمة (الساعة 13:00 محلياً تقريباً لموعد الخطبة)
function nextFriday(now = new Date()) {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((5 - now.getDay() + 7) % 7), 13, 0, 0);
  if (target <= now) target.setDate(target.getDate() + 7);
  return target;
}

function updateCountdown() {
  const diff = nextFriday() - new Date();
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  $('countdown').textContent = `${days} يوم و${hours} ساعة و${mins} دقيقة`;
}

function pickTopic(text) {
  $('topic').value = text;
  renderTopicBrief(text);
  $('formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('topic').focus({ preventScroll: true });
}

// اقتراحات تُثري الموضوع المختار: آية وحديث وواقع محلي ومحور للتركيز.
// نقرة على أي اقتراح تُضيفه إلى التوجيهات الاختيارية.
function renderTopicBrief(topic = '') {
  const t = topic.trim();
  const box = $('topicBrief');
  const group = t ? (currentGroups().find((g) => g.items.includes(t))?.group || '') : '';
  const hints = t ? topicHints(t, group) : [];
  if (!hints.length) { box.hidden = true; return; }
  $('briefTitle').textContent = `اقتراحات لإثراء: ${t}`;
  $('briefList').replaceChildren(...hints.map((h) => el('button', {
    type: 'button', class: 'hint', 'data-kind': h.kind,
    onclick: () => addNote(h.text),
  }, el('span', { class: 'hint-kind' }, HINT_KINDS[h.kind]), el('span', { class: 'hint-text' }, h.text))));
  box.hidden = false;
}

function addNote(text) {
  const notes = $('notes');
  const cur = notes.value.trim();
  if (cur.includes(text)) return toast('هذا الاقتراح مُضاف بالفعل.');
  notes.value = cur ? `${cur}\n${text}` : text;
  toast('أُضيف إلى التوجيهات الاختيارية.');
}

// عناوين الخطب التي خُطبت من قبل: المرفقة والمحفوظة في الأرشيف
function usedTopicTitles() {
  const archived = read(K.archive, []).map((x) => x.title).filter(Boolean);
  const generated = read(K.generatedTopics, []);
  return [...builtInLibrary.map((x) => x.title), ...archived, ...generated].filter(Boolean);
}

// كل موضوع وُلّدت فيه خطبة يُعتبر مخطوباً، فلا يُقترح مرة أخرى
function rememberGeneratedTopic(topic) {
  const list = read(K.generatedTopics, []);
  if (!list.includes(topic)) {
    list.push(topic);
    persist(K.generatedTopics, list.slice(-200));
  }
  renderTopicIdeas();
}

// الاقتراحات المعروضة الآن لكل محور. تُختار عشوائياً عند كل فتح للتطبيق (لا تُحفظ)،
// وتُحفظ فقط المواضيع المحذوفة لكي لا تعود.
let suggestions = {};

function hiddenTopics() {
  return read(K.hiddenTopics, []);
}

function refreshSuggestions() {
  suggestions = syncSuggestions(suggestions, {
    used: usedTopicTitles(), hidden: hiddenTopics(), perGroup: 4, groups: currentGroups(),
  });
}

function currentGroups() {
  return mergeGroups(read(K.extraTopics, {}));
}

// يولّد النموذج مواضيع جديدة لمحور نفدت مواضيعه، ويحفظها في المتصفح
const generatingGroups = new Set();
async function generateTopicsFor(group) {
  const key = getKey();
  if (!key || generatingGroups.has(group)) return;
  generatingGroups.add(group);
  try {
    const known = currentGroups().find((g) => g.group === group)?.items || [];
    const used = usedTopicTitles();
    const system = 'أنت تقترح عناوين مواضيع لخطب الجمعة بالعربية الفصحى. العنوان قصير ودقيق (من 3 إلى 8 كلمات)، ويناسب مسلمي الغربة والمجتمع. أخرج مصفوفة JSON من النصوص فقط، بلا شرح.';
    const user = `المحور: ${group}\nأعطني 8 عناوين جديدة لم تَرِد في هذه القائمة ولا تشبهها:\n${known.map((t) => `- ${t}`).join('\n')}`;
    const raw = await callClaude({ key, model: $('model').value, system, messages: [{ role: 'user', content: user }] });
    const fresh = parseTopicList(raw).filter((t) => !known.includes(t) && !isUsedTopic(t, used));
    if (!fresh.length) return;
    const extra = read(K.extraTopics, {});
    extra[group] = [...new Set([...(extra[group] || []), ...fresh])].slice(-60);
    persist(K.extraTopics, extra);
  } catch (err) {
    console.warn('تعذّر توليد مواضيع جديدة:', err.message);
  } finally {
    generatingGroups.delete(group);
  }
}

// إذا نقص عدد المواضيع المتاحة في محور عن عدد الاقتراحات، يولّد النموذج المزيد
async function topUpTopics() {
  if (!getKey()) return;
  const used = usedTopicTitles();
  const hidden = hiddenTopics();
  let changed = false;
  for (const g of TOPIC_GROUPS) {
    const available = availableFor(g.group, { used, hidden, shown: [], groups: currentGroups() });
    if (available.length < 4) {
      await generateTopicsFor(g.group);
      changed = true;
    }
  }
  if (changed) renderTopicIdeas();
}

function deleteSuggestion(group, topic) {
  const list = read(K.hiddenTopics, []);
  const result = replaceSuggestion(suggestions, group, topic, {
    used: usedTopicTitles(), hidden: list, perGroup: 4, groups: currentGroups(),
  });
  persist(K.hiddenTopics, result.hidden);
  suggestions = result.suggestions;
  renderTopicIdeas();
}

// المحاور صفّ من الأزرار، والضغط على محور يفتح مواضيعه تحته بلون المحور
let openIdeaGroup = null;

function toggleIdeaGroup(name) {
  openIdeaGroup = openIdeaGroup === name ? null : name;
  renderTopicIdeas();
}

function renderTopicIdeas() {
  refreshSuggestions();
  // كل المحاور تبقى ظاهرة حتى لو نفدت مواضيعها، فلا يختفي المكان
  const groups = TOPIC_GROUPS.map((g) => ({ ...g, items: suggestions[g.group] || [] }));
  const open = groups.find((g) => g.group === openIdeaGroup);
  if (!open) openIdeaGroup = null;
  const bar = el('div', { class: 'idea-bar' }, ...groups.map((g) => el('button', {
    type: 'button', class: 'idea-pill', 'data-tone': g.tone,
    'aria-expanded': String(openIdeaGroup === g.group),
    onclick: () => toggleIdeaGroup(g.group),
  }, g.group, el('span', { class: 'count' }, `${g.items.length}`))));
  const panel = open ? el('div', { class: 'idea-panel', 'data-tone': open.tone },
    el('div', { class: 'chips' }, ...open.items.map((t) =>
      el('span', { class: 'chip-wrap' },
        el('button', { type: 'button', class: 'chip', onclick: () => pickTopic(t) }, t),
        el('button', {
          type: 'button', class: 'chip-del', title: 'حذف هذا الاقتراح', 'aria-label': `حذف: ${t}`,
          onclick: () => deleteSuggestion(open.group, t),
        }, '×'))))) : null;
  $('topicIdeas').replaceChildren(bar, ...(panel ? [panel] : []));
}

function initHome() {
  renderRecent();
  updateCountdown();
  setInterval(updateCountdown, 60000);

  renderTopicIdeas();
  $('randomTopicBtn').addEventListener('click', () => {
    const all = Object.values(suggestions).flat();
    if (all.length) pickTopic(all[Math.floor(Math.random() * all.length)]);
  });
}

// ---------- قواعد الحياد والحساسية ----------
function currentRules() {
  return effectiveRules(localStorage.getItem(K.rules) || '');
}

function initRules() {
  $('rulesText').value = currentRules();
  $('rulesSaveBtn').addEventListener('click', () => {
    const text = $('rulesText').value.trim();
    if (!text) return toast('أدخل نص القواعد، أو استعد الافتراضية.', true);
    if (!persist(K.rules, text)) return;
    toast('تم حفظ القواعد. ستُستعمل في الخطب القادمة.');
  });
  $('rulesResetBtn').addEventListener('click', async () => {
    if (!(await confirmAction('استعادة القواعد الافتراضية؟ ستفقد تعديلاتك.'))) return;
    localStorage.removeItem(K.rules);
    $('rulesText').value = DEFAULT_RULES;
    toast('تمت استعادة القواعد الافتراضية.');
  });
}

// ---------- ملف الخطيب ----------
function loadProfile() {
  return read(K.profile, {});
}

function renderProfileForm() {
  const saved = loadProfile();
  const nodes = PROFILE_FIELDS.map((f) => {
    const id = `pf-${f.key}`;
    const label = el('label', { for: id }, f.label);
    let input;
    if (f.type === 'choice') {
      // بطاقات اختيار واحد، كما في نبرة الخطاب في khatiib: الزر المختار يُظلَّل
      const hidden = el('input', { type: 'hidden', id, name: f.key, value: saved[f.key] || '' });
      const tiles = f.options.map((o) => el('button', {
        type: 'button', class: 'choice-tile', 'aria-pressed': String(saved[f.key] === o),
        onclick: (e) => {
          hidden.value = o;
          e.currentTarget.parentElement.querySelectorAll('.choice-tile').forEach((b) =>
            b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        },
      }, o));
      return el('div', { class: 'profile-field' }, label, el('div', { class: 'choice-grid' }, ...tiles), hidden);
    }
    if (f.type === 'select') {
      input = el('select', { id, name: f.key }, el('option', { value: '' }, '— اختر —'),
        ...f.options.map((o) => el('option', { value: o }, o)));
    } else {
      input = el('textarea', { id, name: f.key, rows: '2', placeholder: f.placeholder || '' });
    }
    input.value = saved[f.key] || '';
    return el('div', { class: 'profile-field' }, label, input);
  });
  $('profileFields').replaceChildren(...nodes);
}

function initProfile() {
  renderProfileForm();
  $('profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = {};
    for (const f of PROFILE_FIELDS) data[f.key] = $(`pf-${f.key}`).value.trim();
    if (!persist(K.profile, data)) return;
    toast('تم حفظ ملف الخطيب. سيُستعمل في الخطب القادمة.');
  });
  $('profileClearBtn').addEventListener('click', async () => {
    if (!(await confirmAction('مسح ملف الخطيب؟'))) return;
    localStorage.removeItem(K.profile);
    renderProfileForm();
    toast('تم مسح ملف الخطيب.');
  });
}

// ---------- التهيئة ----------
async function loadBuiltInLibrary() {
  try {
    const res = await fetch('./data/khutbas.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    builtInLibrary = await res.json();
  } catch (err) {
    console.warn('تعذّر تحميل خطب الإمام المرفقة:', err.message);
  }
}

function init() {
  initSettings();
  initGoogleSettings();
  initProfile();
  initFormat();
  initRules();
  initSensitive();
  initSummary();
  initHome();
  loadBuiltInLibrary().then(() => { renderTopicIdeas(); topUpTopics(); });
  migrateLegacy();

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.go)));
  $('form').addEventListener('submit', onGenerate);
  $('topic').addEventListener('input', () => renderTopicBrief($('topic').value));
  $('briefClose').addEventListener('click', () => { $('topicBrief').hidden = true; });
  $('date').value = nextFridayISO();
  $('editor').addEventListener('input', () => { refresh(); scheduleAutosave(); });
  // عند مغادرة التطبيق أو تبديل التبويب، يُكتب آخر تعديل فوراً
  document.addEventListener('visibilitychange', () => { if (document.hidden) runAutosave(); });
  window.addEventListener('pagehide', runAutosave);
  $('adjustBtn').addEventListener('click', onAdjust);
  $('saveBtn').addEventListener('click', () => saveToArchive());
  $('copyBtn').addEventListener('click', copyKhutba);
  $('txtBtn').addEventListener('click', exportTxt);
  $('docBtn').addEventListener('click', exportDoc);
  $('printBtn').addEventListener('click', printKhutba);

  $('bulkFiles').addEventListener('change', onBulkFiles);
  $('addManualBtn').addEventListener('click', addManualRef);
  $('clearRefsBtn').addEventListener('click', clearRefs);
  $('archiveSearch').addEventListener('input', renderArchive);

  renderArchive();

  renderRecent();
  renderRefs();
  updateCounts();
  restoreDraft();
  refresh();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* التطبيق يعمل بلا تخزين مؤقت */ });
  }
}

init();
