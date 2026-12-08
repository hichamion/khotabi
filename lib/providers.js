// مزوّدو النماذج: Claude (Anthropic) وDeepSeek. كل مزوّد له عنوان وترويسات وشكل طلب ورد خاص،
// وهذه الدوال الخالصة تُحوّل الطلب الموحّد إليه وتقرأ الرد منه.

export const PROVIDERS = {
  anthropic: {
    label: 'Claude (Anthropic)',
    keyPlaceholder: 'sk-ant-...',
    host: 'api.anthropic.com',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
      { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
      { id: 'claude-opus-5-5', label: 'Opus 5.5' },
    ],
  },
  deepseek: {
    label: 'DeepSeek',
    keyPlaceholder: 'sk-...',
    host: 'api.deepseek.com',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
    ],
  },
};

export const DEFAULT_PROVIDER = 'anthropic';

// الطلب الموحّد: { key, model, system, messages }. يعيد { url, init }.
export function buildProviderRequest(provider, { key, model, system, messages }) {
  if (provider === 'deepseek') {
    return {
      url: 'https://api.deepseek.com/chat/completions',
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          // DeepSeek لا يعرف حقل system منفصلاً، فتوضع التعليمات أول الرسائل بدور system
          messages: [{ role: 'system', content: system }, ...messages],
          // نموذج الاستدلال يحسب تفكيره من الحد نفسه، فيحتاج حداً أعلى حتى يصل إلى النص
          max_tokens: model === 'deepseek-reasoner' ? 32000 : 8192,
          stream: false,
        }),
      },
    };
  }
  return {
    url: 'https://api.anthropic.com/v1/messages',
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        thinking: { type: 'disabled' },
        system,
        messages,
      }),
    },
  };
}

// يستخرج النص وسبب التوقف من رد المزوّد.
export function parseProviderResponse(provider, data = {}) {
  if (provider === 'deepseek') {
    const choice = data.choices?.[0] ?? {};
    return { text: String(choice.message?.content ?? ''), stopReason: choice.finish_reason ?? null, types: choice.message ? 'text' : '' };
  }
  const blocks = data.content || [];
  return {
    text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join(''),
    stopReason: data.stop_reason ?? null,
    types: blocks.map((b) => b.type).join(', '),
  };
}

// رسالة خطأ مفهومة من رد غير ناجح.
export function providerErrorMessage(provider, status, detail = '') {
  if (status === 401) return 'المفتاح غير صالح. راجعه في الإعدادات.';
  if (status === 402) return 'رصيد حساب DeepSeek غير كافٍ. أضف رصيداً ثم أعد المحاولة.';
  if (status === 429) return 'تم تجاوز حد الطلبات. انتظر قليلاً ثم أعد المحاولة.';
  return `خطأ من الخادم (${status})${detail ? ': ' + detail : ''}`;
}
