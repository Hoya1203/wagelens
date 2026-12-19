import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeExtraction, validateExtraction, PAYSLIP_JSON_SCHEMA, NUMERIC_FIELDS, DEDUCTION_FIELDS } from '../public/src/schema.js';
import { buildLetter } from '../public/src/letter.js';
import { auditPayslip } from '../public/src/audit.js';
import { canonicalJson, sha256Hex, auditReceipt } from '../public/src/receipt.js';

const rawUnderpaid = JSON.parse(fs.readFileSync(new URL('../public/samples/sample-underpaid.extraction.json', import.meta.url), 'utf8'));
const rawClean = JSON.parse(fs.readFileSync(new URL('../public/samples/sample-clean.extraction.json', import.meta.url), 'utf8'));

test('normalizeExtraction coerces strings, fills nulls and keeps notes', () => {
  const p = normalizeExtraction({
    is_payslip: true, employer_name: '  행복분식  ', employee_name: '', period_year: '2026', period_month: '11',
    hourly_wage: '10,000', worked_hours: '100', gross_pay: '₩1,200,000', deductions: { national_pension: '45,000' },
    confidence: 'high', notes: ['손글씨', 3],
  });
  assert.equal(p.employer_name, '행복분식');
  assert.equal(p.employee_name, null);
  assert.equal(p.period_year, 2026);
  assert.equal(p.hourly_wage, 10000);
  assert.equal(p.gross_pay, 1200000);
  assert.equal(p.deductions.national_pension, 45000);
  assert.equal(p.deductions.health_insurance, null);
  assert.deepEqual(p.notes, ['손글씨', '3']);
  for (const f of NUMERIC_FIELDS) assert.ok(f in p, `missing ${f}`);
});

test('normalizeExtraction tolerates garbage', () => {
  const p = normalizeExtraction(null);
  assert.equal(p.is_payslip, true);
  assert.equal(p.hourly_wage, null);
  assert.deepEqual(p.notes, []);
});

test('validateExtraction reports missing figures and non-payslips', () => {
  assert.deepEqual(validateExtraction(normalizeExtraction(rawUnderpaid)), []);
  assert.deepEqual(validateExtraction(normalizeExtraction(rawClean)), []);
  const bad = normalizeExtraction({ is_payslip: false });
  const problems = validateExtraction(bad);
  assert.ok(problems.includes('not a payslip'));
  assert.ok(problems.includes('hourly wage or hours missing'));
});

test('JSON schema lists every field the normalizer expects', () => {
  for (const f of NUMERIC_FIELDS) assert.ok(PAYSLIP_JSON_SCHEMA.properties[f], `schema missing ${f}`);
  for (const f of DEDUCTION_FIELDS) assert.ok(PAYSLIP_JSON_SCHEMA.properties.deductions.properties[f], `deductions schema missing ${f}`);
  for (const f of PAYSLIP_JSON_SCHEMA.required) assert.ok(PAYSLIP_JSON_SCHEMA.properties[f], `required field ${f} not in properties`);
});

test('letter quotes the gap, the components and the employee name', () => {
  const p = normalizeExtraction(rawUnderpaid);
  const a = auditPayslip(p);
  const letter = buildLetter(p, a, { today: '2026-12-19' });
  assert.match(letter, /행복분식 화명점 \(가상\) 담당자님/);
  assert.match(letter, /김민준/);
  assert.match(letter, /2026년 11월분/);
  assert.match(letter, /243,200/);
  assert.match(letter, /주휴수당/);
  assert.match(letter, /제17조/);
  assert.match(letter, /2026-12-19/);
});

test('letter for a compliant payslip asks for confirmation instead of a refund', () => {
  const p = normalizeExtraction(rawClean);
  const a = auditPayslip(p);
  const letter = buildLetter(p, a, { today: '2026-12-19' });
  assert.match(letter, /일치합니다/);
  assert.doesNotMatch(letter, /차액 ₩/);
});

test('canonicalJson is order independent; sha256 matches a known vector', async () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } }), canonicalJson({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('audit receipt is deterministic and changes when the numbers change', async () => {
  const p1 = normalizeExtraction(rawUnderpaid);
  const a1 = auditPayslip(p1);
  const r1 = await auditReceipt(p1, a1);
  const r2 = await auditReceipt(normalizeExtraction(rawUnderpaid), auditPayslip(p1));
  assert.equal(r1.hash, r2.hash);
  assert.equal(r1.hash.length, 64);

  const p2 = normalizeExtraction({ ...rawUnderpaid, hourly_wage: 10320 });
  const r3 = await auditReceipt(p2, auditPayslip(p2));
  assert.notEqual(r1.hash, r3.hash);
});
