#!/usr/bin/env node
// Live verification for WageLens.
//   node scripts/live_check.mjs [--url https://wagelens.pages.dev] [--sample underpaid]
// Posts the fictional sample payslip to the deployed /api/extract (Nebius Token Factory →
// nvidia/Nemotron-3.5-Super-VL) and checks the extracted figures. Saves the full response
// under docs/live/.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = arg('--url', process.env.WAGELENS_URL || 'https://wagelens.pages.dev').replace(/\/+$/, '');
const sampleName = arg('--sample', 'underpaid');
const samplePath = path.join(root, 'public', 'samples', `sample-${sampleName}.png`);
const expectedPath = path.join(root, 'public', 'samples', `sample-${sampleName}.extraction.json`);

const log = (...a) => console.log(...a);

const health = await (await fetch(`${base}/api/health`, { cache: 'no-store' })).json();
log('health:', JSON.stringify(health));
if (!health.nebius) {
  log('NOT READY: NEBIUS_API_KEY is not configured on this deployment yet (Builder Program credits pending).');
  process.exit(2);
}

const fd = new FormData();
fd.append('image', new File([fs.readFileSync(samplePath)], `sample-${sampleName}.png`, { type: 'image/png' }));
const started = Date.now();
const res = await fetch(`${base}/api/extract`, { method: 'POST', body: fd });
const text = await res.text();
let data = null;
try { data = JSON.parse(text); } catch { /* keep text */ }
const elapsed = Date.now() - started;

const outDir = path.join(root, 'docs', 'live');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `extract-sample-${sampleName}.json`);
fs.writeFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), base, status: res.status, elapsedMs: elapsed, data }, null, 2));
log(`POST /api/extract → HTTP ${res.status} in ${(elapsed / 1000).toFixed(1)}s · saved ${path.relative(root, outFile)}`);

if (!res.ok || !data?.ok) {
  log('FAILED:', data?.message || text.slice(0, 300));
  process.exit(1);
}

const e = data.extraction || {};
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
const checks = [
  ['hourly_wage', e.hourly_wage, expected.hourly_wage],
  ['worked_hours', e.worked_hours, expected.worked_hours],
  ['overtime_hours', e.overtime_hours, expected.overtime_hours],
  ['holiday_work_hours', e.holiday_work_hours, expected.holiday_work_hours],
  ['base_pay', e.base_pay, expected.base_pay],
  ['weekly_holiday_allowance', e.weekly_holiday_allowance, expected.weekly_holiday_allowance],
  ['gross_pay', e.gross_pay, expected.gross_pay],
  ['net_pay', e.net_pay, expected.net_pay],
];
let failed = 0;
for (const [key, got, want] of checks) {
  const ok = got === want;
  if (!ok) failed += 1;
  log(`  ${ok ? 'PASS' : 'FAIL'} ${key}: got ${got} · expected ${want}`);
}
log(`model: ${data.model} · mode: ${data.mode} · usage: ${JSON.stringify(data.usage)}`);
log(failed === 0 ? 'LIVE VERIFICATION PASSED' : `LIVE VERIFICATION: ${failed} field(s) differ from the fixture (inspect ${path.relative(root, outFile)})`);
process.exit(failed === 0 ? 0 : 1);
