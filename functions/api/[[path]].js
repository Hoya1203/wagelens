/**
 * WageLens — Cloudflare Pages Function (single API route: /api/*).
 *
 *   GET  /api/health     → which upstreams have credentials configured
 *   POST /api/extract    → multipart image → Nebius Token Factory chat/completions
 *                          (nvidia/Nemotron-3.5-Super-VL, strict JSON schema)
 *   POST /api/research   → { query } → Tavily Search API (live 2026 rates)
 *
 * Keys live only in Pages secrets (NEBIUS_API_KEY, TAVILY_API_KEY) and never reach the browser.
 */

const DEFAULT_BASE = 'https://api.tokenfactory.nebius.com/v1';
const DEFAULT_MODEL = 'nvidia/Nemotron-3.5-Super-VL';
const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const SYSTEM_PROMPT = `You are WageLens's payslip reader. You are given one image of a Korean payslip (급여명세서 / 급여내역서 / 급여지급내역). Read the document and return the JSON object described by the schema.

Rules:
- Copy numbers exactly as printed; never invent or infer a number that is not on the document. Use null when a field is absent or unreadable.
- All amounts are KRW integers without commas or currency symbols.
- hourly_wage: the hourly rate printed on the payslip (시급). If only a monthly salary is shown (월급), set hourly_wage to null and put the monthly amount in base_pay.
- worked_hours: hours paid at the base hourly rate for the period (기본근로시간/근무시간). If the payslip lists days only, convert only when days × hours is unambiguous; otherwise null.
- overtime_hours (연장), night_hours (야간 22:00–06:00), holiday_work_hours (휴일): hours in those buckets; 0 if the row exists with no hours; null if the payslip doesn't show them.
- base_pay: 기본급/기본시급 합계 amount; overtime_pay: 연장근로수당; night_pay: 야간수당; holiday_work_pay: 휴일수당; weekly_holiday_allowance: 주휴수당 (0 if the row is 0 or missing); allowances_total: sum of other allowances (식대, 교통비, 직책수당 등); gross_pay: 지급 합계 (급여 총액); net_pay: 실수령액/차인지급액.
- deductions: 국민연금, 건강보험, 장기요양(보험), 고용보험, 소득세, 지방소득세, and anything else summed into other. Use 0 when the line shows 0; null when not shown at all.
- scheduled_weekly_hours: contractual weekly hours if the payslip states them (주 소정근로시간), otherwise null.
- confidence: high when the main figures are clearly legible; medium when some numbers are blurry or estimated; low when the document is mostly unreadable.
- notes: short Korean notes on anything ambiguous, handwritten, cut off, or unusual. Empty array if nothing.
- is_payslip: false when the image is not a Korean payslip at all.`;

export const PAYSLIP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'is_payslip', 'employer_name', 'employee_name', 'period_year', 'period_month',
    'hourly_wage', 'scheduled_weekly_hours', 'worked_hours', 'overtime_hours', 'night_hours', 'holiday_work_hours',
    'base_pay', 'overtime_pay', 'night_pay', 'holiday_work_pay', 'weekly_holiday_allowance', 'allowances_total',
    'gross_pay', 'deductions', 'net_pay', 'confidence', 'notes',
  ],
  properties: {
    is_payslip: { type: 'boolean' },
    employer_name: { type: ['string', 'null'] },
    employee_name: { type: ['string', 'null'] },
    period_year: { type: ['number', 'null'] },
    period_month: { type: ['number', 'null'] },
    hourly_wage: { type: ['number', 'null'] },
    scheduled_weekly_hours: { type: ['number', 'null'] },
    worked_hours: { type: ['number', 'null'] },
    overtime_hours: { type: ['number', 'null'] },
    night_hours: { type: ['number', 'null'] },
    holiday_work_hours: { type: ['number', 'null'] },
    base_pay: { type: ['number', 'null'] },
    overtime_pay: { type: ['number', 'null'] },
    night_pay: { type: ['number', 'null'] },
    holiday_work_pay: { type: ['number', 'null'] },
    weekly_holiday_allowance: { type: ['number', 'null'] },
    allowances_total: { type: ['number', 'null'] },
    gross_pay: { type: ['number', 'null'] },
    deductions: {
      type: 'object',
      additionalProperties: false,
      required: ['national_pension', 'health_insurance', 'long_term_care', 'employment_insurance', 'income_tax', 'local_income_tax', 'other'],
      properties: {
        national_pension: { type: ['number', 'null'] },
        health_insurance: { type: ['number', 'null'] },
        long_term_care: { type: ['number', 'null'] },
        employment_insurance: { type: ['number', 'null'] },
        income_tax: { type: ['number', 'null'] },
        local_income_tax: { type: ['number', 'null'] },
        other: { type: ['number', 'null'] },
      },
    },
    net_pay: { type: ['number', 'null'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'array', items: { type: 'string' } },
  },
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

/** Pull a JSON object out of a model reply: strip <think>, fences and any prose around it. */
export function cleanModelJson(raw) {
  let text = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (/<think>/i.test(text)) text = text.slice(Math.max(0, text.indexOf('{')));
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    JSON.parse(text);
    return text;
  } catch { /* fall through */ }
  const end = text.lastIndexOf('}');
  if (end < 0) return text;
  for (let start = text.indexOf('{'); start >= 0 && start < end; start = text.indexOf('{', start + 1)) {
    const candidate = text.slice(start, end + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch { /* keep looking */ }
  }
  return text.slice(Math.max(0, text.indexOf('{')), end + 1);
}

/** Build the OpenAI-compatible request body for Nebius Token Factory. */
export function buildNebiusBody({ model, dataUrl, mode }) {
  return {
    model,
    max_tokens: 16384,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this Korean payslip and return the JSON described by the schema.' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
    response_format:
      mode === 'schema'
        ? { type: 'json_schema', json_schema: { name: 'payslip_extraction', schema: PAYSLIP_SCHEMA, strict: true } }
        : { type: 'json_object' },
  };
}

/** Call Nebius Token Factory chat/completions with one payslip image. Falls back to JSON mode on 400. */
export async function extractWithNebius(env, dataUrl, fetchImpl = fetch) {
  const base = String(env.NEBIUS_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '');
  const model = env.NEBIUS_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  let lastErr = null;

  for (const mode of ['schema', 'json']) {
    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.NEBIUS_API_KEY}` },
      body: JSON.stringify(buildNebiusBody({ model, dataUrl, mode })),
    });
    const text = await res.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch { /* keep text */ }

    if (!res.ok) {
      lastErr = { status: res.status, message: payload?.error?.message || payload?.message || text.slice(0, 300) };
      if (res.status === 400 && mode === 'schema') continue; // json_schema unsupported → try json_object
      return { ok: false, error: lastErr.message, upstreamStatus: res.status };
    }
    if (!payload?.choices?.[0]?.message) return { ok: false, error: 'Upstream returned no choices' };

    const message = payload.choices[0].message;
    const content = typeof message.content === 'string'
      ? message.content
      : Array.isArray(message.content)
        ? message.content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('')
        : '';
    let extraction = null;
    try { extraction = JSON.parse(cleanModelJson(content)); } catch { /* handled below */ }
    if (!extraction) {
      return { ok: false, error: 'The model reply did not contain a JSON object', rawHead: content.slice(0, 300) };
    }
    return {
      ok: true,
      extraction,
      mode,
      model: payload.model || model,
      usage: payload.usage || null,
      reasoning: message.reasoning_content || message.reasoning || null,
      ms: Date.now() - started,
    };
  }
  return { ok: false, error: lastErr?.message || 'Nebius Token Factory request failed' };
}

/** Tavily Search API call for live 2026 rate sources. */
export async function researchWithTavily(env, query, fetchImpl = fetch) {
  const res = await fetchImpl('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query, topic: 'general', search_depth: 'basic', max_results: 5, include_answer: false }),
  });
  const text = await res.text();
  let payload = null;
  try { payload = JSON.parse(text); } catch { /* keep text */ }
  if (!res.ok) return { ok: false, error: payload?.detail?.error || payload?.detail || payload?.message || text.slice(0, 200) };
  return {
    ok: true,
    query,
    answer: payload.answer || null,
    results: (payload.results || []).map((r) => ({
      title: r.title || '',
      url: r.url || '',
      content: (r.content || '').slice(0, 600),
      score: r.score ?? null,
    })),
  };
}

export async function handleRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' },
    });
  }

  if (path === 'health' && method === 'GET') {
    return json({
      ok: true,
      nebius: Boolean(env.NEBIUS_API_KEY),
      tavily: Boolean(env.TAVILY_API_KEY),
      model: env.NEBIUS_MODEL || DEFAULT_MODEL,
      base: env.NEBIUS_BASE_URL || DEFAULT_BASE,
      policyYear: 2026,
    });
  }

  if (path === 'extract' && method === 'POST') {
    if (!env.NEBIUS_API_KEY) {
      return json({ error: 'NEBIUS_NOT_CONFIGURED', message: 'Nebius Token Factory credits are pending; live extraction is off.' }, 503);
    }
    let form;
    try { form = await request.formData(); } catch { return json({ error: 'BAD_REQUEST', message: 'Send multipart/form-data with an image field.' }, 400); }
    const file = form.get('image');
    if (!file || typeof file === 'string') return json({ error: 'BAD_REQUEST', message: 'Attach a payslip image.' }, 400);
    if (!ALLOWED_TYPES.includes(file.type)) return json({ error: 'UNSUPPORTED_TYPE', message: 'Use JPEG, PNG or WebP.' }, 415);
    if (file.size === 0) return json({ error: 'EMPTY_FILE', message: 'The image is empty.' }, 400);
    if (file.size > MAX_IMAGE_BYTES) return json({ error: 'TOO_LARGE', message: 'Image is larger than 3.5 MB. Try a smaller photo.' }, 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dataUrl = `data:${file.type};base64,${toBase64(bytes)}`;
    const result = await extractWithNebius(env, dataUrl, fetchImpl);
    if (!result.ok) return json({ error: 'EXTRACTION_FAILED', message: result.error, upstreamStatus: result.upstreamStatus ?? null }, 502);
    return json(result);
  }

  if (path === 'research' && method === 'POST') {
    if (!env.TAVILY_API_KEY) return json({ error: 'TAVILY_NOT_CONFIGURED', message: 'Tavily is not configured for this deployment.' }, 503);
    let body = {};
    try { body = await request.json(); } catch { /* ignore */ }
    const query = String(body.query || '').trim().slice(0, 300);
    if (!query) return json({ error: 'BAD_REQUEST', message: 'query is required.' }, 400);
    const result = await researchWithTavily(env, query, fetchImpl);
    if (!result.ok) return json({ error: 'RESEARCH_FAILED', message: result.error }, 502);
    return json(result);
  }

  return json({ error: 'NOT_FOUND' }, 404);
}

export async function onRequest(context) {
  try {
    return await handleRequest(context.request, context.env, fetch);
  } catch (err) {
    return json({ error: 'INTERNAL', message: String(err?.message || err) }, 500);
  }
}
