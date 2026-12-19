import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanModelJson, toBase64, buildNebiusBody, handleRequest, SYSTEM_PROMPT, PAYSLIP_SCHEMA } from '../functions/api/[[path]].js';

const fixture = JSON.parse(fs.readFileSync(new URL('../public/samples/sample-underpaid.extraction.json', import.meta.url), 'utf8'));

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function imageRequest() {
  const fd = new FormData();
  fd.append('image', new File([PNG_BYTES], 'payslip.png', { type: 'image/png' }));
  return new Request('https://wagelens.pages.dev/api/extract', { method: 'POST', body: fd });
}

function nebiusOk(extraction = fixture) {
  return new Response(JSON.stringify({
    model: 'nvidia/Nemotron-3.5-Super-VL',
    choices: [{ message: { content: JSON.stringify(extraction), reasoning_content: 'reading the table' } }],
    usage: { prompt_tokens: 1234, completion_tokens: 321 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

test('cleanModelJson strips reasoning blocks, fences and prose', () => {
  assert.equal(cleanModelJson('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(cleanModelJson('<think>maybe { no</think>{"b":2}'), '{"b":2}');
  assert.equal(cleanModelJson('Here you go: {"c":{"d":3}} thanks'), '{"c":{"d":3}}');
  assert.equal(cleanModelJson('{"a":1}'), '{"a":1}');
});

test('toBase64 matches Buffer', () => {
  assert.equal(toBase64(PNG_BYTES), Buffer.from(PNG_BYTES).toString('base64'));
});

test('buildNebiusBody sends an image data URL and strict JSON schema', () => {
  const body = buildNebiusBody({ model: 'nvidia/Nemotron-3.5-Super-VL', dataUrl: 'data:image/png;base64,AAAA', mode: 'schema' });
  assert.equal(body.model, 'nvidia/Nemotron-3.5-Super-VL');
  assert.equal(body.response_format.type, 'json_schema');
  assert.equal(body.response_format.json_schema.schema, PAYSLIP_SCHEMA);
  assert.equal(body.messages[1].content[1].image_url.url, 'data:image/png;base64,AAAA');
  const jsonMode = buildNebiusBody({ model: 'm', dataUrl: 'data:x', mode: 'json' });
  assert.equal(jsonMode.response_format.type, 'json_object');
  assert.match(SYSTEM_PROMPT, /payslip/);
});

test('GET /api/health reflects configured credentials', async () => {
  const res = await handleRequest(new Request('https://x/api/health'), {});
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.nebius, false);
  assert.equal(body.tavily, false);
  assert.equal(body.model, 'nvidia/Nemotron-3.5-Super-VL');

  const res2 = await handleRequest(new Request('https://x/api/health'), { NEBIUS_API_KEY: 'k', TAVILY_API_KEY: 't', NEBIUS_MODEL: 'custom' });
  const body2 = await res2.json();
  assert.equal(body2.nebius, true);
  assert.equal(body2.tavily, true);
  assert.equal(body2.model, 'custom');
});

test('POST /api/extract without NEBIUS_API_KEY returns 503 NEBIUS_NOT_CONFIGURED', async () => {
  const res = await handleRequest(imageRequest(), {}, async () => { throw new Error('should not be called'); });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'NEBIUS_NOT_CONFIGURED');
});

test('POST /api/extract calls Nebius Token Factory and returns the parsed extraction', async () => {
  const calls = [];
  const mock = async (url, init) => {
    calls.push({ url: String(url), init });
    return nebiusOk();
  };
  const res = await handleRequest(imageRequest(), { NEBIUS_API_KEY: 'test-key' }, mock);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'schema');
  assert.equal(body.extraction.hourly_wage, 10000);
  assert.equal(body.reasoning, 'reading the table');
  assert.equal(body.usage.prompt_tokens, 1234);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.tokenfactory.nebius.com/v1/chat/completions');
  assert.equal(calls[0].init.headers.authorization, 'Bearer test-key');
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.model, 'nvidia/Nemotron-3.5-Super-VL');
  assert.match(sent.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
  assert.equal(sent.response_format.type, 'json_schema');
});

test('POST /api/extract falls back to json_object when json_schema returns 400', async () => {
  let n = 0;
  const mock = async () => {
    n += 1;
    if (n === 1) return new Response(JSON.stringify({ error: { message: 'response_format json_schema not supported' } }), { status: 400 });
    return nebiusOk();
  };
  const res = await handleRequest(imageRequest(), { NEBIUS_API_KEY: 'k' }, mock);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.mode, 'json');
  assert.equal(n, 2);
});

test('POST /api/extract rejects non-images and empty bodies', async () => {
  const fd = new FormData();
  fd.append('image', new File(['hello'], 'note.txt', { type: 'text/plain' }));
  const res = await handleRequest(new Request('https://x/api/extract', { method: 'POST', body: fd }), { NEBIUS_API_KEY: 'k' }, async () => nebiusOk());
  assert.equal(res.status, 415);

  const res2 = await handleRequest(new Request('https://x/api/extract', { method: 'POST', body: new FormData() }), { NEBIUS_API_KEY: 'k' }, async () => nebiusOk());
  assert.equal(res2.status, 400);
});

test('POST /api/extract returns 502 when the model reply has no JSON', async () => {
  const mock = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Sorry, I cannot read this.' } }] }), { status: 200 });
  const res = await handleRequest(imageRequest(), { NEBIUS_API_KEY: 'k' }, mock);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'EXTRACTION_FAILED');
});

test('POST /api/research calls Tavily with the query and returns sources', async () => {
  const calls = [];
  const mock = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({
      query: JSON.parse(init.body).query,
      results: [{ title: '고용노동부', url: 'https://www.moel.go.kr/x', content: '2026년 최저임금 시간급 10,320원', score: 0.91 }],
    }), { status: 200 });
  };
  const req = new Request('https://x/api/research', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '2026년 최저임금' }) });
  const res = await handleRequest(req, { TAVILY_API_KEY: 'tvly-test' }, mock);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.results[0].url, 'https://www.moel.go.kr/x');
  assert.equal(calls[0].url, 'https://api.tavily.com/search');
  assert.equal(calls[0].init.headers.authorization, 'Bearer tvly-test');
  assert.equal(JSON.parse(calls[0].init.body).query, '2026년 최저임금');
});

test('POST /api/research without key or query fails cleanly', async () => {
  const req = new Request('https://x/api/research', { method: 'POST', body: JSON.stringify({ query: 'x' }) });
  const r1 = await handleRequest(req, {}, async () => { throw new Error('no call'); });
  assert.equal(r1.status, 503);

  const req2 = new Request('https://x/api/research', { method: 'POST', body: JSON.stringify({}) });
  const r2 = await handleRequest(req2, { TAVILY_API_KEY: 't' }, async () => { throw new Error('no call'); });
  assert.equal(r2.status, 400);
});

test('unknown API path returns 404', async () => {
  const res = await handleRequest(new Request('https://x/api/nope'), {});
  assert.equal(res.status, 404);
});
